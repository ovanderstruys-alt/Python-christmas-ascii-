// Device capability detection used to choose a sensible starting quality tier.

export function detectDevice(renderer) {
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const isMobile = isIOS || isAndroid || (touch && Math.min(screen.width, screen.height) < 900);
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || (isIOS ? 4 : 4);

  let gpu = 'unknown';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch { /* ignore */ }
  const g = String(gpu).toLowerCase();

  // Score the device; higher is better.
  let score = 0;
  score += Math.min(cores, 8) * 0.5;
  score += Math.min(memory, 8) * 0.5;
  if (/apple gpu|apple m\d|adreno \(tm\) 7\d\d|adreno \(tm\) 8\d\d|mali-g7[1-9]|mali-g[6-9]\d\d|immortalis|xclipse|nvidia|geforce|radeon|rtx|intel\(r\) (iris|arc)/.test(g)) score += 3;
  if (/adreno \(tm\) [3-5]\d\d|mali-[t4]|mali-g[35]\d|powervr|swiftshader|llvmpipe|software/.test(g)) score -= 3;
  if (!isMobile) score += 2;

  let tier = 'medium';
  if (score >= 9) tier = 'high';
  else if (score < 5) tier = 'low';
  if (/swiftshader|llvmpipe|software/.test(g)) tier = 'low';

  // Compressed texture support is reported for the performance overlay and used to pick texture budgets.
  const compressed = [];
  try {
    const gl = renderer.getContext();
    for (const name of ['WEBGL_compressed_texture_astc', 'WEBGL_compressed_texture_etc', 'WEBGL_compressed_texture_s3tc', 'EXT_texture_compression_bptc']) {
      if (gl.getExtension(name)) compressed.push(name.replace(/^(WEBGL|EXT)_compressed_texture_|EXT_texture_compression_/, ''));
    }
  } catch { /* ignore */ }

  return { isIOS, isAndroid, isMobile, touch, cores, memory, gpu: String(gpu), tier, score, compressed };
}
