// Bridge to the Electron shell (electron/preload.js). In a plain browser `native` is null
// and everything degrades to the pure-web behaviour.

export const native = window.native || null;

export const pathToUrl = p => 'app://app/__file/' + p.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');

/** File-like object for a file on disk, read lazily over the app://file/ protocol. */
export class PathFile {
  constructor(path, size) {
    this.path = path;
    this.size = size;
    this.name = path.split(/[\\/]/).pop();
    this.type = '';
    this.url = pathToUrl(path);
  }
  slice(a = 0, b = this.size) {
    const url = this.url;
    return {
      arrayBuffer: async () => {
        const r = await fetch(url, { headers: { Range: `bytes=${a}-${b - 1}` } });
        const blob = await r.blob();
        return (r.status === 206 ? blob : blob.slice(a, b)).arrayBuffer();
      },
    };
  }
  async arrayBuffer() { return (await fetch(this.url)).arrayBuffer(); }
  async text() { return (await fetch(this.url)).text(); }
}
