import { ArrowDown, ArrowUp, ImageOff, Plus, Trash2, XCircle } from 'lucide-react';
import { Button, Field } from './ui';

/** The four question types of the platform. */
export const TYPE_LABEL = { single: 'Bir javobli', multiple: 'Ko‘p javobli', true_false: 'To‘g‘ri / noto‘g‘ri', short: 'Qisqa javob' };

export const blankQuestion = (type = 'single') => ({
  key: crypto.randomUUID(),
  type,
  text: '',
  options: type === 'single' || type === 'multiple' ? ['', ''] : [],
  correct: type === 'true_false' ? [0] : [],
  accepted: '',
  points: 1,
  imageId: null,
  imageUrl: null,
});

/** A question from the server (or from a read file) → the editor's form. */
export function fromServer(q) {
  return {
    key: q.id ?? crypto.randomUUID(),
    type: q.type,
    text: q.text,
    options: q.type === 'single' || q.type === 'multiple' ? [...q.options] : [],
    correct: q.type === 'short' ? [] : [...q.correct],
    accepted: q.type === 'short' ? q.correct.join('\n') : '',
    points: q.points ?? 1,
    imageId: q.imageId ?? null,
    imageUrl: q.imageUrl ?? null,
  };
}

export function toServer(q) {
  const base = { type: q.type, text: q.text.trim(), points: Number(q.points) || 1, imageId: q.imageId ?? null };
  if (q.type === 'short')
    return {
      ...base,
      correct: q.accepted
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    };
  if (q.type === 'true_false') return { ...base, correct: q.correct.slice(0, 1) };
  return { ...base, options: q.options.map((o) => o.trim()), correct: q.correct };
}

/** The picture of a question (read from the teacher's Word file); served only to those who may see it. */
export function QuestionImage({ url, alt }) {
  if (!url) return null;
  return <img className="question-image" src={url} alt={alt} loading="lazy" />;
}

export function QuestionEditor({ q, index, total, onChange, onMove, onRemove }) {
  const choice = q.type === 'single' || q.type === 'multiple';
  const toggle = (k) => {
    if (q.type === 'multiple') onChange({ correct: q.correct.includes(k) ? q.correct.filter((x) => x !== k) : [...q.correct, k].sort() });
    else onChange({ correct: [k] });
  };
  return (
    <fieldset className="question-edit">
      <legend className="row-between" style={{ width: '100%' }}>
        <span className="row" style={{ gap: 8 }}>
          <strong>{index + 1}-savol</strong>
          <select className="select select-sm" aria-label={`${index + 1}-savol turi`} value={q.type} onChange={(e) => onChange(changeType(q, e.target.value))}>
            {Object.entries(TYPE_LABEL).map(([type, label]) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </select>
        </span>
        <span className="cell-actions">
          {onMove && (
            <>
              <Button size="sm" variant="ghost" className="btn-icon" aria-label="Yuqoriga" disabled={index === 0} onClick={() => onMove(-1)}>
                <ArrowUp size={14} />
              </Button>
              <Button size="sm" variant="ghost" className="btn-icon" aria-label="Pastga" disabled={index === total - 1} onClick={() => onMove(1)}>
                <ArrowDown size={14} />
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" className="btn-icon" aria-label="Savolni o‘chirish" disabled={total === 1} onClick={onRemove}>
            <Trash2 size={14} />
          </Button>
        </span>
      </legend>
      <textarea className="input" rows={2} maxLength={2000} placeholder="Savol matni" aria-label={`${index + 1}-savol matni`} value={q.text} onChange={(e) => onChange({ text: e.target.value })} />
      {q.imageUrl && (
        <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <QuestionImage url={q.imageUrl} alt={`${index + 1}-savol rasmi`} />
          <Button size="sm" variant="ghost" icon={<ImageOff size={14} />} onClick={() => onChange({ imageId: null, imageUrl: null })}>
            Rasmni olib tashlash
          </Button>
        </div>
      )}
      {choice && (
        <div className="stack" style={{ gap: 6 }}>
          {q.options.map((o, k) => (
            <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }} key={k}>
              <input
                type={q.type === 'multiple' ? 'checkbox' : 'radio'}
                name={`correct-${q.key}`}
                checked={q.correct.includes(k)}
                onChange={() => toggle(k)}
                aria-label={`${String.fromCharCode(65 + k)} — to‘g‘ri javob`}
              />
              <input
                className="input"
                maxLength={300}
                value={o}
                placeholder={`${String.fromCharCode(65 + k)} variant`}
                aria-label={`${index + 1}-savol, ${String.fromCharCode(65 + k)} variant`}
                onChange={(e) => onChange({ options: q.options.map((x, j) => (j === k ? e.target.value : x)) })}
              />
              <Button
                size="sm"
                variant="ghost"
                className="btn-icon"
                aria-label="Variantni o‘chirish"
                disabled={q.options.length <= 2}
                onClick={() => onChange({ options: q.options.filter((_, j) => j !== k), correct: q.correct.filter((x) => x !== k).map((x) => (x > k ? x - 1 : x)) })}
              >
                <XCircle size={14} />
              </Button>
            </div>
          ))}
          <div>
            <Button size="sm" variant="ghost" icon={<Plus size={14} />} disabled={q.options.length >= 8} onClick={() => onChange({ options: [...q.options, ''] })}>
              Variant
            </Button>
          </div>
        </div>
      )}
      {q.type === 'true_false' && (
        <div className="row">
          {['To‘g‘ri', 'Noto‘g‘ri'].map((label, k) => (
            <label key={label} className="row small" style={{ gap: 6 }}>
              <input type="radio" name={`tf-${q.key}`} checked={q.correct[0] === k} onChange={() => onChange({ correct: [k] })} /> {label}
            </label>
          ))}
        </div>
      )}
      {q.type === 'short' && (
        <Field label="Qabul qilinadigan javoblar (har biri yangi qatorda)" hint="Bo‘sh qoldirsangiz — javobni o‘zingiz baholaysiz. Katta-kichik harf va ortiqcha bo‘shliq farq qilmaydi.">
          <textarea className="input" rows={2} value={q.accepted} onChange={(e) => onChange({ accepted: e.target.value })} />
        </Field>
      )}
      <label className="row small" style={{ gap: 8 }}>
        Ball:
        <input
          className="input"
          style={{ width: 90 }}
          type="number"
          min={1}
          max={100}
          value={q.points}
          onChange={(e) => onChange({ points: e.target.value })}
          aria-label={`${index + 1}-savol balli`}
        />
      </label>
    </fieldset>
  );
}

/** Another type keeps what still fits: the text always; the options between single and multiple. */
function changeType(q, type) {
  if (type === q.type) return {};
  const choice = (t) => t === 'single' || t === 'multiple';
  if (choice(type) && choice(q.type)) return { type, correct: type === 'single' ? q.correct.slice(0, 1) : q.correct };
  if (choice(type)) return { type, options: q.options.length >= 2 ? q.options : ['', ''], correct: [] };
  if (type === 'true_false') return { type, options: [], correct: [0] };
  return { type, options: [], correct: [], accepted: q.accepted ?? '' };
}
