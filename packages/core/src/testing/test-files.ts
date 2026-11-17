/**
 * TEST-ONLY builders of real test files (a Word document with automatic numbering, formatting and a
 * picture) for the «Fayldan test» reader. The files open in Word and LibreOffice.
 */
import { strToU8, zipSync } from 'fflate';

/** A 2×2 red PNG (TEST fixture). */
export const TEST_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGO4pK19SVubAUIBACMKBKHF7QijAAAAAElFTkSuQmCC', 'base64');

export type DocxRun = string | { text: string; bold?: boolean; underline?: boolean; highlight?: string; color?: string };
export type DocxParagraph = string | { runs: DocxRun[]; list?: { id: number; level?: number }; picture?: boolean };
export type DocxList = { id: number; levels: { fmt: 'decimal' | 'upperLetter' | 'lowerLetter' | 'russianUpper' | 'bullet'; text: string }[] };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function run(r: DocxRun): string {
  const o = typeof r === 'string' ? { text: r } : r;
  const props = [o.bold ? '<w:b/>' : '', o.underline ? '<w:u w:val="single"/>' : '', o.color ? `<w:color w:val="${o.color}"/>` : '', o.highlight ? `<w:highlight w:val="${o.highlight}"/>` : ''].join(
    '',
  );
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(o.text)}</w:t></w:r>`;
}

const PICTURE = (n: number) =>
  `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="914400" cy="914400"/><wp:docPr id="${n}" name="Rasm ${n}"/>` +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="rasm${n}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
  '<pic:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';

/** A Word document from paragraphs (TEST-ONLY). */
export function buildDocx(paragraphs: DocxParagraph[], lists: DocxList[] = [], picture: Buffer = TEST_PNG): Buffer {
  let pictures = 0;
  const body = paragraphs
    .map((p) => {
      const para = typeof p === 'string' ? { runs: [p] } : p;
      const ppr = para.list ? `<w:pPr><w:numPr><w:ilvl w:val="${para.list.level ?? 0}"/><w:numId w:val="${para.list.id}"/></w:numPr></w:pPr>` : '';
      const pic = para.picture ? PICTURE(++pictures) : '';
      return `<w:p>${ppr}${para.runs.map(run).join('')}${pic}</w:p>`;
    })
    .join('');
  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    `<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const numbering =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    lists
      .map(
        (l) =>
          `<w:abstractNum w:abstractNumId="${l.id}">${l.levels
            .map(
              (lv, i) =>
                `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${lv.fmt}"/><w:lvlText w:val="${esc(lv.text)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`,
            )
            .join('')}</w:abstractNum>`,
      )
      .join('') +
    lists.map((l) => `<w:num w:numId="${l.id}"><w:abstractNumId w:val="${l.id}"/></w:num>`).join('') +
    '</w:numbering>';
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/_rels/document.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
        '<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>',
    ),
    'word/document.xml': strToU8(document),
    'word/numbering.xml': strToU8(numbering),
    'word/media/image1.png': new Uint8Array(picture),
  };
  return Buffer.from(zipSync(files, { level: 6 }));
}
