// ReShiki runs in a dedicated document so its canvas, focus, shortcuts and worker
// lifecycle are independent of the host's views. Never interpolate drawing data into HTML.
(function (root) {
  'use strict';
  const payload = name => document.getElementById('rs-' + name).content.textContent;
  async function unpack(encoded) {
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded)
      : Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }

  // This function is serialized into the iframe. All module URLs refer to local blobs.
  async function startFrame(asset, initial, onDirtyChange) {
    const modules = JSON.parse(new TextDecoder().decode(await unpack(asset('sources'))));
    const url = (...chunks) => URL.createObjectURL(new Blob(chunks, { type: 'text/javascript' }));
    const link = (source, key, value) => {
      if (!source.includes(key)) throw new Error('Unexpected module import: ' + key);
      return source.replace(key, value);
    };
    const resolve = (file, imports) => Object.entries(imports).reduce((code, [key, dep]) =>
      link(code, key, url(modules[dep])), modules[file]);
    let workerURL;
    globalThis.ocgWorkerURL = () => {
      if (!workerURL) {
        workerURL = url('"use strict";\n', unpack.toString(), '\nconst workerBytes="', asset('worker'), '";\n', modules['worker.js']);
      }
      return workerURL;
    };
    const entry = resolve('editor.js', {
      '../dist/editor/reshiki.js': 'reshiki.js', './fonts.js': 'fonts.js',
      './initialization.js': 'initialization.js',
    });
    const { mount } = await import(url(entry));
    const module = await unpack(asset('editor'));
    const instance = await mount(document.getElementById('canvas'), {
      module, cjkFont: false, onDirtyChange, ...initial,
    });
    return instance;
  }

  async function boot(frame, initial, onDirtyChange) {
    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    // Block online lookups, fonts and external resources even when online OCG features are enabled.
    frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'wasm-unsafe-eval\' blob:; worker-src blob:; style-src \'unsafe-inline\'; img-src data: blob:; connect-src \'none\'">' +
      '<style>html,body,#canvas{height:100%;width:100%;margin:0;overflow:hidden}</style></head>' +
      '<body><div id="canvas"></div><script>' + unpack.toString() + '\n' + startFrame.toString() + '<' + '/script></body></html>';
    await loaded;
    return frame.contentWindow.startFrame(payload, initial, onDirtyChange);
  }

  function install({ $, T, download, apply, validate, inspect }) {
    const dialog = $('#rs-dialog'), frame = $('#rs-frame'), note = $('#rs-note');
    let editor, source, busy = false;
    const dirty = value => { $('#rs-dirty').hidden = !value; };
    // Keep the drawing intact. Only the explicit Apply buttons change the workbench.
    const analysis = $('#rs-analysis');
    let timer, revision = 0;
    function queuePreview() {
      const current = ++revision;
      clearTimeout(timer);
      analysis.textContent = '';
      if (!editor || !dialog.open) return;
      timer = setTimeout(async () => {
        if (!dialog.open || current !== revision) return;
        let summary;
        try {
          const rxn = await editor.save('rsmi').catch(() => '');
          summary = rxn.includes('>') ? inspect('rsmi', rxn.trim()) : inspect('smiles', (await editor.save('smiles')).trim());
        } catch {
          summary = { text: T('未识别出可分析的结构'), warn: true };
        }
        if (current !== revision) return;
        analysis.textContent = summary.text;
        analysis.classList.toggle('warn', summary.warn);
      }, 450);
    }
    const status = (message = '', error = false) => {
      note.textContent = message.replace(/ReShiki/gi, 'OCG').replace(/ChemDraw/gi, 'CDXML');
      note.classList.toggle('rs-error', error);
    };
    const setBusy = value => {
      busy = value;
      for (const el of dialog.querySelectorAll('[data-rs-action]')) el.disabled = busy || !editor;
      frame.inert = busy;
    };
    async function task(fn) {
      if (busy) return;
      setBusy(true);
      status();
      try { await fn(); }
      catch (err) { status(String(err?.message || err).slice(0, 350), true); }
      finally { setBusy(false); }
    }
    async function load(data, format) {
      if (editor.isDirty() && !root.confirm(T('当前画布有未保存的改动。确认载入其他结构？'))) return false;
      const { warnings } = await editor.load(data, format);
      source = { data, format };
      status(warnings.join(' '), warnings.length > 0);
      dirty(editor.isDirty());
      queuePreview();
      return true;
    }
    function open(data, format) {
      if (!dialog.open) dialog.showModal();
      if (busy) return;
      task(async () => {
        if (!editor) {
          status(T('正在启动本地绘图引擎…'));
          try {
            // Start blank: an unsupported structure must not disable the Open action.
            editor = await boot(frame, {}, dirty);
            editor.onChange(queuePreview);
          } catch (e) {
            status(T('无法启动画布，请使用支持 WebGL 2 或 WebGPU 的新版浏览器。') + ' ' + String(e?.message || e).slice(0, 200), true);
            return;
          }
          status();
        }
        if (data && (source?.data !== data || source.format !== format)) await load(data, format);
        else queuePreview();
      });
    }
    const readSource = format => format === 'rsmi' ? $('#r-rx').value.trim() : $('#m-smi').value.trim();
    $('#m-draw').onclick = () => open(readSource('smiles'), 'smiles');
    $('#r-draw').onclick = () => open(readSource('rsmi'), 'rsmi');
    $('#rs-resume').onclick = () => open();
    $('#rs-close').onclick = () => dialog.close();
    dialog.oncancel = event => event.preventDefault(); // Escape belongs to the drawing tools.
    $('#rs-open').onclick = () => $('#rs-file').click();
    $('#rs-file').onchange = event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      task(async () => {
        if (file.size > 8 * 1024 * 1024) throw new Error(T('文件超过 8 MiB。'));
        const ext = file.name.split('.').pop().toLowerCase();
        const format = ['rsk', 'mol', 'rxn', 'rsmi', 'cdxml', 'cdx'].includes(ext) ? ext : 'auto';
        await load(new Uint8Array(await file.arrayBuffer()), format);
      });
    };
    $('#rs-save').onclick = () => task(async () => {
      const ext = $('#rs-output').value;
      const mime = { svg: 'image/svg+xml', png: 'image/png', rsk: 'application/json', cdxml: 'chemical/x-cdxml' };
      const data = await editor.save(ext);
      download('drawing.' + ext, mime[ext] || 'application/octet-stream', data);
      status(T('已导出绘图文件。'));
    });
    for (const format of ['smiles', 'rsmi']) {
      $('#rs-use-' + format).onclick = () => task(async () => {
        let data;
        try {
          if (format === 'smiles') {
            const rxn = await editor.save('rsmi').catch(() => '');
            if (rxn.includes('>')) return status(T('此图含有反应，请使用「核对反应」。'), true);
          }
          data = (await editor.save(format)).trim();
          validate(format, data);
        } catch (err) {
          const hint = format === 'rsmi'
            ? T('请检查反应箭头，并在 Reaction roles 中指定反应物和产物。')
            : T('请选择可导出的分子结构。');
          status(hint + ' ' + String(err?.message || err).slice(0, 240), true);
          return;
        }
        source = { data, format };
        dialog.close();
        apply(format, data);
      });
    }
    $('#rs-notices').onclick = async () => {
      const text = await unpack(payload('licenses'));
      download('OCG-LICENSES.txt', 'text/plain;charset=utf-8', text);
    };
    setBusy(false);
    return { open };
  }
  root.OCGEditor = { install };
})(window);
