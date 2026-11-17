import { useId, useRef, useState } from 'react';
import { Download, ExternalLink, Eye, FileSpreadsheet, FileText, Image as ImageIcon, Paperclip, UploadCloud, X } from 'lucide-react';
import { fileUrl } from '../lib/api';
import { fmtSize } from '../lib/format';

import { Modal } from './ui';

export const ACCEPT = {
  pdf: { attr: 'application/pdf,.pdf', exts: ['pdf'], hint: 'PDF' },
  pdfImage: { attr: 'application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp', exts: ['pdf', 'jpg', 'jpeg', 'png', 'webp'], hint: 'PDF yoki rasm (JPG, PNG, WEBP)' },
  import: {
    attr: '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
    exts: ['xlsx', 'csv', 'pdf', 'jpg', 'jpeg', 'png', 'webp'],
    hint: 'Excel (.xlsx), CSV, PDF yoki rasm',
  },
};

const ext = (name) => name.split('.').pop()?.toLowerCase() ?? '';

/**
 * File chooser with drag & drop. Files are checked by extension and size here only to give quick
 * feedback — the server checks the real content type of every upload again.
 */
export function FilePicker({ files, onChange, accept, max = 1, maxMb = 20, label = 'Faylni tanlang', id }) {
  const auto = useId();
  const inputId = id ?? auto;
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState(null);
  const spec = ACCEPT[accept];

  const add = (list) => {
    if (!list) return;
    const picked = Array.from(list);
    const bad = picked.find((f) => !spec.exts.includes(ext(f.name)) && !(accept !== 'pdf' && f.type.startsWith('image/')));
    if (bad) return setError(`«${bad.name}» qabul qilinmaydi. Ruxsat: ${spec.hint}.`);
    const big = picked.find((f) => f.size > maxMb * 1024 * 1024);
    if (big) return setError(`«${big.name}» juda katta (${fmtSize(big.size)}). Eng ko‘pi ${maxMb} MB.`);
    const next = max === 1 ? picked.slice(0, 1) : [...files, ...picked].slice(0, max);
    if (max > 1 && files.length + picked.length > max) setError(`Ko‘pi bilan ${max} ta fayl.`);
    else setError(null);
    onChange(next);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDrag(false);
    add(e.dataTransfer.files);
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <label
        htmlFor={inputId}
        className="dropzone"
        data-drag={drag}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
      >
        <UploadCloud size={26} aria-hidden />
        <span>
          <strong>{label}</strong>
          <span className="tiny muted" style={{ display: 'block' }}>
            yoki shu yerga tashlang · {spec.hint} · {maxMb} MB gacha{max > 1 ? ` · ${max} tagacha` : ''}
          </span>
        </span>
        <input
          ref={input}
          id={inputId}
          type="file"
          className="sr-only"
          accept={spec.attr}
          multiple={max > 1}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
      {files.length > 0 && (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="file-item">
              <FileIcon mime={f.type} name={f.name} />
              <span className="file-main">
                <span className="file-name">{f.name}</span>
                <span className="tiny muted">{fmtSize(f.size)}</span>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-icon"
                aria-label={`${f.name} faylini olib tashlash`}
                onClick={() => {
                  onChange(files.filter((_, k) => k !== i));
                  setError(null);
                }}
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FileIcon({ mime, name }) {
  if (mime.startsWith('image/')) return <ImageIcon size={18} aria-hidden className="file-icon" />;
  if (mime === 'application/pdf' || name?.toLowerCase().endsWith('.pdf')) return <FileText size={18} aria-hidden className="file-icon" />;
  if (name && /\.(xlsx|csv)$/i.test(name)) return <FileSpreadsheet size={18} aria-hidden className="file-icon" />;
  return <Paperclip size={18} aria-hidden className="file-icon" />;
}

/** A stored file with preview and download. */
export function StoredFile({ file, title }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="file-item">
      {file.mime.startsWith('image/') ? <img className="file-thumb" src={fileUrl(file.id)} alt="" loading="lazy" /> : <FileIcon mime={file.mime} name={file.name} />}
      <span className="file-main">
        <span className="file-name" title={file.name}>
          {title ?? file.name}
        </span>
        <span className="tiny muted">
          {fmtSize(file.size)}
          {file.pageCount ? ` · ${file.pageCount} bet` : ''}
        </span>
      </span>
      <span className="file-actions">
        <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`${title ?? file.name} — ko‘rish`} title="Ko‘rish" onClick={() => setOpen(true)}>
          <Eye size={16} />
        </button>
        <a className="btn btn-ghost btn-sm btn-icon" href={fileUrl(file.id, true)} aria-label={`${title ?? file.name} — yuklab olish`} title="Yuklab olish">
          <Download size={16} />
        </a>
      </span>
      {open && <FilePreview file={file} title={title} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function FilePreview({ file, title, onClose }) {
  const url = fileUrl(file.id);
  const image = file.mime.startsWith('image/');
  return (
    <Modal
      title={title ?? file.name}
      onClose={onClose}
      wide
      footer={
        <>
          <a className="btn" href={url} target="_blank" rel="noopener">
            <ExternalLink size={16} aria-hidden /> Yangi oynada ochish
          </a>
          <a className="btn btn-primary" href={fileUrl(file.id, true)}>
            <Download size={16} aria-hidden /> Yuklab olish
          </a>
        </>
      }
    >
      {image ? <img src={url} alt={title ?? file.name} className="preview-image" /> : <iframe src={url} title={title ?? file.name} className="preview-pdf" />}
    </Modal>
  );
}

/** Thumbnail for an image file (falls back to an icon for PDFs). */
export function FileThumb({ file, onOpen }) {
  return (
    <button type="button" className="thumb" onClick={onOpen} aria-label={`${file.name} — ko‘rish`}>
      {file.mime.startsWith('image/') ? <img src={fileUrl(file.id)} alt="" loading="lazy" /> : <FileText size={34} aria-hidden />}
    </button>
  );
}
