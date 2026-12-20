// Browser UCI worker for the single-thread Emscripten builds hosted by 0x88.
const ASSET_BASE = 'https://assets.0x88.app';
const ENGINES = {
  berserk: {
    label: 'Berserk',
    factory: 'Berserk',
    js: '/berserk/berserk-emscripten.js',
    wasm: '/berserk/berserk-emscripten.wasm',
    data: '/berserk/berserk-emscripten.data'
  },
  plentychess: {
    label: 'PlentyChess',
    factory: 'PlentyChess',
    js: '/plentychess/plentychess-emscripten.js',
    wasm: '/plentychess/plentychess-emscripten.wasm',
    data: '/plentychess/plentychess-emscripten.data',
    preloadPath: '/processed.bin'
  },
  stormphrax: {
    label: 'Stormphrax',
    factory: 'Stormphrax',
    js: '/stormphrax/stormphrax-emscripten.js',
    wasm: '/stormphrax/stormphrax-emscripten.wasm',
    data: '/stormphrax/stormphrax-emscripten.data',
    preloadPath: '/undertown.nnue'
  }
};

let engineModule = null;
let activeSearchId = null;
let loading = false;

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Download failed (' + response.status + '): ' + url);
  return response.arrayBuffer();
}

async function initialize(engineKey) {
  if (loading) throw new Error('An engine is already loading in this worker.');
  const config = ENGINES[engineKey];
  if (!config) throw new Error('Unknown browser engine: ' + engineKey);
  loading = true;
  try {
    const jsUrl = ASSET_BASE + config.js;
    const wasmUrl = ASSET_BASE + config.wasm;
    const dataUrl = ASSET_BASE + config.data;
    const [glueResponse, wasmBytes, dataBytes] = await Promise.all([
      fetch(jsUrl),
      fetchBytes(wasmUrl),
      fetchBytes(dataUrl)
    ]);
    if (!glueResponse.ok) throw new Error('Engine loader download failed (' + glueResponse.status + ').');
    const glueText = await glueResponse.text();
    const glueBlob = URL.createObjectURL(new Blob([glueText + '\n//# sourceURL=' + jsUrl], { type: 'text/javascript' }));
    try {
      importScripts(glueBlob);
    } finally {
      URL.revokeObjectURL(glueBlob);
    }
    const factory = self[config.factory];
    if (typeof factory !== 'function') throw new Error(config.label + ' WebAssembly factory was not found.');
    let compiledWasm = await WebAssembly.compile(wasmBytes);
    let preloadedData = dataBytes;
    engineModule = await factory({
      instantiateWasm(imports, receiveInstance) {
        const module = compiledWasm;
        compiledWasm = null;
        const instance = new WebAssembly.Instance(module, imports);
        receiveInstance(instance, module);
        return instance.exports;
      },
      getPreloadedPackage() {
        const bytes = preloadedData;
        preloadedData = null;
        if (!bytes) throw new Error('Missing ' + config.label + ' NNUE data.');
        return bytes;
      },
      locateFile(file) {
        if (file.endsWith('.wasm')) return wasmUrl;
        if (file.endsWith('.data')) return dataUrl;
        return new URL(file, jsUrl).href;
      },
      postRun(module) {
        if (!config.preloadPath) return;
        try {
          module.FS_unlink(config.preloadPath);
        } catch (error) {
          if (!error || error.errno !== 44) throw error;
        }
      },
      print(line) {
        const output = String(line);
        self.postMessage({ type: 'line', line: output });
        if (output.startsWith('bestmove ')) {
          const bestmove = output.match(/^bestmove\s+(\S+)/)?.[1] || '';
          self.postMessage({ type: 'bestmove', bestmove, id: activeSearchId });
          activeSearchId = null;
        }
      },
      printErr(line) {
        self.postMessage({ type: 'info', line: String(line) });
      }
    });
    engineModule.ccall('command', null, ['string'], ['uci']);
    engineModule.ccall('command', null, ['string'], ['isready']);
    self.postMessage({ type: 'ready', engine: engineKey });
  } finally {
    loading = false;
  }
}

self.onmessage = event => {
  const message = event.data || {};
  try {
    if (message.type === 'init') {
      initialize(message.engine).catch(error => self.postMessage({
        type: 'error',
        error: error && error.message ? error.message : String(error)
      }));
      return;
    }
    if (message.type === 'command') {
      if (!engineModule) throw new Error('Engine is not ready.');
      const command = String(message.command || '');
      if (command.startsWith('go ')) activeSearchId = message.id ?? null;
      engineModule.ccall('command', null, ['string'], [command]);
      return;
    }
  } catch (error) {
    self.postMessage({ type: 'error', error: error && error.message ? error.message : String(error) });
  }
};
