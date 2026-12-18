const fs = require('node:fs');
const path = require('node:path');
const { deflateSync, inflateSync } = require('node:zlib');

const escapePdfText = (value) => String(value ?? '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\x20-\x7e]/g, '?')
  .replace(/[\\()]/g, '\\$&');

const textAt = (text, x, y, font, size, color, maxWidth) => {
  const value = String(text ?? '');
  const widthFactor = font === 'F3' ? 0.48 : 0.52;
  const fittedSize = maxWidth ? Math.min(size, maxWidth / Math.max(value.length * widthFactor, 1)) : size;
  return `${color} rg BT /${font} ${fittedSize.toFixed(2)} Tf ${x} ${y} Td (${escapePdfText(value)}) Tj ET`;
};

const loadSignatureImage = () => {
  const signaturePath = path.resolve(__dirname, '../../frontend/src/assets/01-sig.png');
  const png = fs.readFileSync(signaturePath);
  let width;
  let height;
  let bitDepth;
  let colorType;
  let interlace;
  const imageData = [];

  for (let offset = 8; offset < png.length;) {
    const chunkLength = png.readUInt32BE(offset);
    const chunkType = png.toString('ascii', offset + 4, offset + 8);
    const chunkData = png.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === 'IHDR') {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      interlace = chunkData[12];
    } else if (chunkType === 'IDAT') {
      imageData.push(chunkData);
    } else if (chunkType === 'IEND') {
      break;
    }
    offset += chunkLength + 12;
  }

  if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
    throw new Error('Certificate signature must be a non-interlaced 8-bit RGBA PNG.');
  }

  const decoded = inflateSync(Buffer.concat(imageData));
  const rowLength = width * 4;
  const rgba = Buffer.alloc(height * rowLength);
  for (let row = 0; row < height; row += 1) {
    const filter = decoded[row * (rowLength + 1)];
    const sourceOffset = row * (rowLength + 1) + 1;
    const targetOffset = row * rowLength;
    for (let column = 0; column < rowLength; column += 1) {
      const raw = decoded[sourceOffset + column];
      const left = column >= 4 ? rgba[targetOffset + column - 4] : 0;
      const above = row > 0 ? rgba[targetOffset + column - rowLength] : 0;
      const upperLeft = row > 0 && column >= 4 ? rgba[targetOffset + column - rowLength - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = above;
      else if (filter === 3) predictor = Math.floor((left + above) / 2);
      else if (filter === 4) {
        const estimate = left + above - upperLeft;
        const leftDistance = Math.abs(estimate - left);
        const aboveDistance = Math.abs(estimate - above);
        const upperLeftDistance = Math.abs(estimate - upperLeft);
        predictor = leftDistance <= aboveDistance && leftDistance <= upperLeftDistance
          ? left
          : aboveDistance <= upperLeftDistance ? above : upperLeft;
      } else if (filter !== 0) {
        throw new Error(`Unsupported PNG filter: ${filter}`);
      }
      rgba[targetOffset + column] = (raw + predictor) & 0xff;
    }
  }

  const rgb = Buffer.alloc(width * height * 3);
  const alpha = Buffer.alloc(width * height);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const red = rgba[pixel * 4];
    const green = rgba[pixel * 4 + 1];
    const blue = rgba[pixel * 4 + 2];
    const sourceAlpha = rgba[pixel * 4 + 3] / 255;
    const luminance = (red * 0.2126 + green * 0.7152 + blue * 0.0722) / 255;
    const inkAlpha = Math.max(0, Math.min(1, (0.86 - luminance) / 0.62)) * sourceAlpha;

    rgb[pixel * 3] = 26;
    rgb[pixel * 3 + 1] = 51;
    rgb[pixel * 3 + 2] = 87;
    alpha[pixel] = Math.round(inkAlpha * 255);
  }

  return { width, height, rgb: deflateSync(rgb), alpha: deflateSync(alpha) };
};

const createCertificatePdf = ({ name, internshipTitle, duration, issuedAt, certificateNumber, isPreview = false }) => {
  const issuedDate = issuedAt
    ? new Date(issuedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : '';
  const pageWidth = 842;
  const pageHeight = 595;
  const sidebarWidth = 252;
  const displayCertificateNumber = certificateNumber || 'PENDING';
  const signatureImage = loadSignatureImage();
  const commands = [
    'q',
    `0 0 ${pageWidth} ${pageHeight} re W n`,
    '1 1 1 rg 0 0 842 595 re f',
    `0.09 0.20 0.31 rg 0 0 ${sidebarWidth} ${pageHeight} re f`,
    '0.07 0.26 0.39 rg 0 0 m 252 0 l 252 180 l 0 82 l h f',
    '0.10 0.30 0.43 rg 0 470 m 252 520 l 252 595 l 0 595 l h f',
    '0.12 0.61 0.69 rg 252 0 6 595 re f',
    '0.12 0.61 0.69 rg 304 442 56 4 re f',
    '0.96 0.98 0.98 rg 30 491 190 68 re f',
    '0.12 0.61 0.69 RG 2 w 47 514 29 22 re S',
    '0.12 0.61 0.69 RG 3 w 51 521 m 59 529 l 71 529 l S',
    textAt('NEXUS SDR', 82, 526, 'F2', 17, '0.10 0.43 0.55', 126),
    textAt('INTERNSHIP PROGRAM', 82, 507, 'F2', 7, '0.10 0.43 0.55', 126),
    textAt('INTERNSHIP', 32, 438, 'F2', 9, '0.66 0.82 0.87', 188),
    textAt('COMPLETION', 32, 421, 'F2', 9, '0.66 0.82 0.87', 188),
    '0.48 0.65 0.71 RG 0.7 w 32 112 m 220 112 l S',
    textAt('CERTIFICATE NO.', 32, 94, 'F2', 7, '0.62 0.78 0.84', 188),
    textAt(displayCertificateNumber, 32, 77, 'F2', 10, '1 1 1', 188),
    ...(isPreview ? [
      '0.12 0.61 0.69 RG 1 w 32 133 188 24 re S',
      textAt('PREVIEW - NOT ISSUED', 43, 141, 'F2', 9, '0.83 0.94 0.95', 168),
    ] : []),
    textAt('NEXUS SDR  |  INTERNSHIP PROGRAM', 32, 48, 'F1', 6, '0.80 0.88 0.90', 188),
    textAt('Certificate', 304, 490, 'F2', 36, '0.10 0.19 0.27', 500),
    textAt('of Internship Completion', 304, 463, 'F2', 19, '0.10 0.19 0.27', 500),
    textAt('This certificate is proudly presented to', 304, 416, 'F1', 11, '0.39 0.45 0.49', 500),
    textAt(name, 304, 374, 'F2', 29, '0.10 0.19 0.27', 500),
    '0.80 0.85 0.86 RG 0.8 w 304 353 m 806 353 l S',
    textAt('for successfully completing the internship in', 304, 326, 'F1', 11, '0.39 0.45 0.49', 500),
    textAt(internshipTitle, 304, 294, 'F2', 19, '0.12 0.61 0.69', 500),
    textAt('INTERNSHIP DURATION', 304, 264, 'F1', 9, '0.39 0.45 0.49', 220),
    textAt(duration || 'Internship program', 304, 245, 'F2', 13, '0.10 0.19 0.27', 220),
    textAt('Event on', 304, 218, 'F1', 9, '0.39 0.45 0.49', 220),
    textAt(issuedDate, 304, 198, 'F2', 13, '0.10 0.19 0.27', 270),
    '0.72 0.79 0.81 RG 0.8 w 330 118 m 522 118 l S',
    '0.72 0.79 0.81 RG 0.8 w 574 118 m 766 118 l S',
    'q 112 0 0 49 626 119 cm /Sig Do Q',
    textAt('Nexus SDR', 396, 96, 'F2', 11, '0.10 0.19 0.27', 160),
    textAt('PROGRAM DIRECTOR', 374, 79, 'F1', 8, '0.48 0.55 0.59', 160),
    textAt('Authorized Signature', 614, 96, 'F2', 11, '0.10 0.19 0.27', 160),
    textAt('NEXUS SDR', 631, 79, 'F1', 8, '0.48 0.55 0.59', 160),
    '0.12 0.61 0.69 rg 258 0 584 7 re f',
    'Q',
  ].join('\n');
  const stream = Buffer.from(commands, 'ascii');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << /Sig 8 0 R >> >> /Contents 7 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream.toString('ascii')}\nendstream`,
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${signatureImage.width} /Height ${signatureImage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask 9 0 R /Length ${signatureImage.rgb.length} >>\nstream\n`, 'ascii'),
      signatureImage.rgb,
      Buffer.from('\nendstream', 'ascii'),
    ]),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${signatureImage.width} /Height ${signatureImage.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${signatureImage.alpha.length} >>\nstream\n`, 'ascii'),
      signatureImage.alpha,
      Buffer.from('\nendstream', 'ascii'),
    ]),
  ];

  const pdfParts = [Buffer.from('%PDF-1.4\n', 'ascii')];
  let pdfLength = pdfParts[0].length;
  const offsets = [0];
  objects.forEach((object, index) => {
    const objectBuffer = Buffer.isBuffer(object) ? object : Buffer.from(object, 'ascii');
    const objectStart = Buffer.from(`${index + 1} 0 obj\n`, 'ascii');
    const objectEnd = Buffer.from('\nendobj\n', 'ascii');
    offsets.push(pdfLength);
    pdfParts.push(objectStart, objectBuffer, objectEnd);
    pdfLength += objectStart.length + objectBuffer.length + objectEnd.length;
  });
  const xrefOffset = pdfLength;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  pdfParts.push(Buffer.from(xref, 'ascii'));
  return Buffer.concat(pdfParts);
};

module.exports = { createCertificatePdf };
