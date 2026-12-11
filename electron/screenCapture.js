const { desktopCapturer } = require('electron');

async function capturePrimaryScreenJpeg() {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1280, height: 720 },
      fetchWindowIcons: false,
    });
    const first = sources && sources[0];
    if (!first || !first.thumbnail || first.thumbnail.isEmpty()) {
      return { ok: false, error: 'Gagal menangkap layar (izin atau display tidak tersedia).' };
    }

    const size = first.thumbnail.getSize();
    const jpegBuf = first.thumbnail.toJPEG(75);
    const base64 = jpegBuf.toString('base64');

    return {
      ok: true,
      mimeType: 'image/jpeg',
      width: size.width,
      height: size.height,
      base64,
      dataUrl: `data:image/jpeg;base64,${base64}`,
      capturedAt: Date.now(),
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Terjadi kesalahan saat menangkap layar.',
    };
  }
}

module.exports = {
  capturePrimaryScreenJpeg,
};
