import { CATEGORY_LABEL, type ActivityCategory, type ActivityInput } from '../../api/activities';
import { CONTENT_MAX, TITLE_MAX, type ActivityFieldErrors } from './validate';

const CATEGORIES = Object.keys(CATEGORY_LABEL) as ActivityCategory[];

type FormProps = {
  form: ActivityInput;
  errors: ActivityFieldErrors;
  disabled: boolean;
  onChange: (f: ActivityInput) => void;
};

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <div id={id} className="err">
      {message}
    </div>
  ) : null;
}

export function ActivityForm({ form, errors, disabled, onChange }: FormProps) {
  const field = (name: keyof ActivityInput) => ({
    id: `activity-${name}`,
    disabled,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `activity-${name}-err` : undefined,
  });
  return (
    <div>
      <div className="inline-fields">
        <div>
          <label htmlFor="activity-heldOn">日付（必須）</label>
          <input type="date" {...field('heldOn')} value={form.heldOn} onChange={(e) => onChange({ ...form, heldOn: e.target.value })} />
          <FieldError id="activity-heldOn-err" message={errors.heldOn} />
        </div>
        <div>
          <label htmlFor="activity-startTime">開始（15 分ごと）</label>
          <input
            type="time"
            step={900}
            {...field('startTime')}
            value={form.startTime}
            onChange={(e) => onChange({ ...form, startTime: e.target.value })}
          />
          <FieldError id="activity-startTime-err" message={errors.startTime} />
        </div>
        <div>
          <label htmlFor="activity-endTime">終了</label>
          <input
            type="time"
            step={900}
            {...field('endTime')}
            value={form.endTime}
            onChange={(e) => onChange({ ...form, endTime: e.target.value })}
          />
          <FieldError id="activity-endTime-err" message={errors.endTime} />
        </div>
        <div>
          <label htmlFor="activity-category">種類</label>
          <select
            {...field('category')}
            value={form.category}
            onChange={(e) => onChange({ ...form, category: e.target.value as ActivityCategory })}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label htmlFor="activity-title">題名（必須、{TITLE_MAX} 文字まで）</label>
      <input className="name" {...field('title')} value={form.title} onChange={(e) => onChange({ ...form, title: e.target.value })} />
      <FieldError id="activity-title-err" message={errors.title} />

      <label htmlFor="activity-content">内容</label>
      <textarea {...field('content')} value={form.content} onChange={(e) => onChange({ ...form, content: e.target.value })} />
      <div className={form.content.length > CONTENT_MAX ? 'count red' : 'count'}>
        {form.content.length.toLocaleString('ja-JP')} / {CONTENT_MAX.toLocaleString('ja-JP')} 文字
      </div>
      <FieldError id="activity-content-err" message={errors.content} />
    </div>
  );
}
