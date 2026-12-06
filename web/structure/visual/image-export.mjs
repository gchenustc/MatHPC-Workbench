// Baseline little-endian TIFF, one uncompressed strip, RGB or straight-alpha RGBA.
export function encodeTiff({width, height, data}, transparent) {
  const channels = transparent ? 4 : 3;
  const bytes = width * height * channels;
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 64_000_000 || data.length !== width * height * 4) {
    throw new RangeError('TIFF 图像尺寸超出限制。');
  }
  const fields = [
    [256,4,1,width], [257,4,1,height], [258,3,channels,0], [259,3,1,1], [262,3,1,2],
    [273,4,1,0], [274,3,1,1], [277,3,1,channels], [278,4,1,height], [279,4,1,bytes],
    [282,5,1,0], [283,5,1,0], [284,3,1,1], [296,3,1,2],
    ...(transparent ? [[338,3,1,2]] : [])
  ];
  const sampleOffset = 8 + 2 + fields.length * 12 + 4;
  const xResolution = sampleOffset + channels * 2, yResolution = xResolution + 8, pixelOffset = yResolution + 8;
  const buffer = new ArrayBuffer(pixelOffset + bytes), view = new DataView(buffer);
  view.setUint16(0, 0x4949, true); view.setUint16(2, 42, true); view.setUint32(4, 8, true);
  view.setUint16(8, fields.length, true);
  for (const [index, [tag, type, count, value]] of fields.entries()) {
    const at = 10 + index * 12;
    view.setUint16(at, tag, true); view.setUint16(at+2, type, true); view.setUint32(at+4, count, true);
    const offsets = {258:sampleOffset,273:pixelOffset,282:xResolution,283:yResolution};
    view.setUint32(at+8, offsets[tag] ?? value, true);
  }
  for (let i = 0; i < channels; i++) view.setUint16(sampleOffset + 2*i, 8, true);
  for (const offset of [xResolution,yResolution]) {
    view.setUint32(offset,72,true); view.setUint32(offset+4,1,true);
  }
  const pixels = new Uint8Array(buffer, pixelOffset);
  if (transparent) pixels.set(data);
  else for (let i = 0, j = 0; i < data.length; i += 4) {
    pixels[j++] = data[i]; pixels[j++] = data[i+1]; pixels[j++] = data[i+2];
  }
  return buffer;
}
