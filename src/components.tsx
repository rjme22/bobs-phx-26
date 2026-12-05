import { useEffect, useState } from 'react';
import type { BetSettings, Course, Settings, Team } from './model';
import { randomId } from './model';

export function NumberField({ label, value, onChange, min, max, step = 1, placeholder = 'TODO', disabled = false }: {
  label: string; value: number | null; onChange: (value: number | null) => void;
  min?: number; max?: number; step?: number; placeholder?: string; disabled?: boolean;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const [error, setError] = useState('');
  useEffect(() => { setText(value === null ? '' : String(value)); }, [value]);
  const signed = min !== undefined && min < 0;
  const validNumber = (v: string) => /^-?\d+(\.\d+)?$/.test(v) && Number.isFinite(Number(v)) &&
    (min === undefined || Number(v) >= min) && (max === undefined || Number(v) <= max) &&
    Math.abs(Number(v) / step - Math.round(Number(v) / step)) < 0.000001;
  return <label>{label}<input type={signed ? 'text' : 'number'} inputMode={signed ? 'text' : step === 1 ? 'numeric' : 'decimal'} min={min} max={max} step={step}
    value={text} placeholder={placeholder} disabled={disabled} aria-invalid={!!error}
    onChange={e => { const v = e.target.value; setText(v); setError(''); if (v === '' && !e.target.validity.badInput) onChange(null); else if ((signed ? validNumber(v) : e.target.validity.valid) && Number.isFinite(Number(v))) onChange(Number(v)); }}
    onBlur={e => { if (!e.target.validity.valid || (signed && text !== '' && !validNumber(text))) { setError(`Enter ${step === 1 ? 'a whole number' : 'a number'}${min !== undefined ? ` from ${min}` : ''}${max !== undefined ? ` to ${max}` : ''}. Last valid value retained.`); setText(value === null ? '' : String(value)); } }} />{error && <small className="balance-negative">{error}</small>}</label>;
}
export function Check({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <label className="check"><input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />{label}</label>;
}
export function BetEditor({ value, onChange, disabled = false }: { value: BetSettings; onChange: (bets: BetSettings) => void; disabled?: boolean }) {
  return <div>
    <Check label="Team bets" checked={value.teamEnabled} disabled={disabled} onChange={teamEnabled => onChange({ ...value, teamEnabled })} />
    <Check label="Individual bets" checked={value.individualEnabled} disabled={disabled} onChange={individualEnabled => onChange({ ...value, individualEnabled })} />
    {(['team', 'individual'] as const).map(kind => <div key={kind}>
      <h3>{kind === 'team' ? 'Team' : 'Individual'} stakes / player</h3>
      <div className="grid2">
        {(['front', 'back', 'full'] as const).map(segment => <NumberField key={segment} label={`${segment === 'full' ? '18 holes' : segment === 'front' ? 'Front 9' : 'Back 9'} ($)`} min={0} max={100000} value={value[kind][segment]} disabled={disabled}
          onChange={v => onChange({ ...value, [kind]: { ...value[kind], [segment]: v ?? 0 } })} />)}
      </div>
    </div>)}
    <Check label="Carry all-player/all-team ties forward" checked={value.carryover} disabled={disabled} onChange={carryover => onChange({ ...value, carryover })} />
    <p className="muted">Whole dollars only. Zero disables a bet. Stakes are per player, not per team. No presses or payments.</p>
  </div>;
}
export function TeamEditor({ settings, teams, onChange }: { settings: Settings; teams: Team[]; onChange: (teams: Team[]) => void }) {
  const [name, setName] = useState('');
  return <div>
    {teams.map(team => <div className="card" key={team.id}>
      <div className="row"><label>Team name<input value={team.name} onChange={e => onChange(teams.map(t => t.id === team.id ? { ...t, name: e.target.value } : t))} /></label>
        <button className="danger icon-button" aria-label={`Remove ${team.name}`} onClick={() => onChange(teams.filter(t => t.id !== team.id))}>×</button></div>
      {settings.players.map(p => <Check key={p.id} label={p.name} checked={team.playerIds.includes(p.id)} onChange={checked => {
        onChange(teams.map(t => t.id === team.id ? { ...t, playerIds: checked ? [...t.playerIds, p.id] : t.playerIds.filter(id => id !== p.id) } : checked ? { ...t, playerIds: t.playerIds.filter(id => id !== p.id) } : t));
      }} />)}
      <small>{team.playerIds.length} players</small>
    </div>)}
    <div className="inline"><label>New team<input value={name} placeholder="Team name" maxLength={60} onChange={e => setName(e.target.value)} /></label><button disabled={!name.trim()} onClick={() => { onChange([...teams, { id: randomId(), name: name.trim(), playerIds: [] }]); setName(''); }}>Add</button></div>
  </div>;
}
export function CourseEditor({ course, onChange }: { course: Course; onChange: (course: Course) => void }) {
  return <div>
    <p className="notice">Enter verified scorecard values for the actual tees played. No course data has been guessed. SI must be unique from 1 to 18.</p>
    {course.tees.map(tee => <div key={tee.id} className="tee-row">
      <label>Tee name<input value={tee.name} maxLength={60} onChange={e => onChange({ ...course, tees: course.tees.map(t => t.id === tee.id ? { ...t, name: e.target.value } : t) })} /></label>
      <div className="grid2">
        <NumberField label="Rating (50–90)" min={50} max={90} step={0.1} value={tee.rating} onChange={rating => onChange({ ...course, tees: course.tees.map(t => t.id === tee.id ? { ...t, rating } : t) })} />
        <NumberField label="Slope (55–155)" min={55} max={155} value={tee.slope} onChange={slope => onChange({ ...course, tees: course.tees.map(t => t.id === tee.id ? { ...t, slope } : t) })} />
        <NumberField label="Total yardage (optional)" min={0} max={10000} value={tee.yardage} onChange={yardage => onChange({ ...course, tees: course.tees.map(t => t.id === tee.id ? { ...t, yardage } : t) })} />
      </div>
    </div>)}
    <button onClick={() => onChange({ ...course, tees: [...course.tees, { id: randomId(), name: 'TODO: tee name', rating: null, slope: null, yardage: null, holeYardages: Array(18).fill(null) }] })}>Add tee</button>
    <p className="muted">Hole yardages below are an optional general reference. Tee-specific yardages can be entered below each scorecard.</p>
    {course.holes.map((hole, i) => <div className="course-hole" key={hole.number}>
      <strong>{hole.number}</strong>
      <NumberField label="Par" value={hole.par} min={3} max={6} onChange={par => onChange({ ...course, holes: course.holes.map((h, j) => j === i ? { ...h, par } : h) })} />
      <NumberField label="SI" value={hole.strokeIndex} min={1} max={18} onChange={strokeIndex => onChange({ ...course, holes: course.holes.map((h, j) => j === i ? { ...h, strokeIndex } : h) })} />
      <NumberField label="Yards" value={hole.yardage} min={0} max={1000} onChange={yardage => onChange({ ...course, holes: course.holes.map((h, j) => j === i ? { ...h, yardage } : h) })} />
    </div>)}
    {course.tees.map(tee => <details className="details" key={tee.id}><summary>{tee.name}: hole yardages (optional)</summary><div className="grid2">{course.holes.map((h, i) => <NumberField key={h.number} label={`Hole ${h.number} yards`} min={0} max={1000} value={tee.holeYardages[i] ?? null} onChange={yards => onChange({ ...course, tees: course.tees.map(t => t.id === tee.id ? { ...t, holeYardages: course.holes.map((_, j) => j === i ? yards : t.holeYardages[j] ?? null) } : t) })} />)}</div></details>)}
  </div>;
}
