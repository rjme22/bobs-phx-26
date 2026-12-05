import { useEffect, useState } from 'react';
import type { BetSettings, Course, Player, Settings, Team, Tee } from './model';
import { randomId, teeRated, signedIndex } from './model';
import { calculateCourseHandicap } from './domain';

export function TeeSwatch({ tee }: { tee: Pick<Tee, 'color' | 'name'> }) {
  return <span className="tee-swatch" aria-hidden="true" style={{ background: tee.color ?? 'transparent' }} />;
}
/** Tap-to-choose tee list showing colour, yardage, rating/slope and this golfer's course handicap. */
export function TeePicker({ course, player, value, disabled, onChoose }: {
  course: Course; player: Pick<Player, 'handicapIndex'>; value: string; disabled?: boolean; onChoose: (teeId: string) => void;
}) {
  const par = course.holes.every(h => h.par !== null) ? course.holes.reduce((n, h) => n + h.par!, 0) : null;
  return <div className="tee-picker" role="radiogroup" aria-label={`${course.name} tees`}>
    {course.tees.map(t => {
      const rated = teeRated(t);
      const ch = rated && par !== null ? calculateCourseHandicap(player.handicapIndex, t.slope, t.rating, par) : null;
      return <button key={t.id} type="button" role="radio" aria-checked={value === t.id} className={`tee-option${value === t.id ? ' selected' : ''}`}
        disabled={disabled || !rated} onClick={() => onChoose(t.id)}>
        <TeeSwatch tee={t} />
        <span className="tee-main"><strong>{t.name}</strong><small>{t.yardage ? `${t.yardage.toLocaleString()} yds` : 'Yardage TBD'}{rated ? ` · ${t.rating}/${t.slope}` : ' · not rated'}</small></span>
        <span className="tee-hcp">{ch !== null && ch !== undefined ? <><small>CH</small>{signedIndex(ch)}</> : ''}</span>
      </button>;
    })}
  </div>;
}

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
export function CourseEditor({ course, onChange, published }: { course: Course; onChange: (course: Course) => void; published?: Course }) {
  const setTee = (id: string, patch: Partial<Tee>) => onChange({ ...course, tees: course.tees.map(t => t.id === id ? { ...t, ...patch } : t) });
  return <div>
    <p className="muted">{course.source ? `Pre-filled from published scorecards: ${course.source}` : 'Enter values from the official scorecard.'} Golfers choose their own tees on the Me tab.</p>
    {published && <button type="button" onClick={() => { if (confirm(`Replace ${course.name} pars, stroke indexes and tees with the published scorecard?`)) onChange({ ...published, id: course.id }); }}>Reset to published scorecard</button>}
    <h3>Tees</h3>
    {course.tees.map(tee => <details key={tee.id} className="details tee-row"><summary><TeeSwatch tee={tee} /> {tee.name || 'Tee name'} · {tee.yardage ? `${tee.yardage} yds` : 'yardage TBD'} · {teeRated(tee) ? `${tee.rating}/${tee.slope}` : 'not rated'}</summary>
      <div className="grid2">
        <label>Tee name<input value={tee.name} placeholder="Tee name" maxLength={60} onChange={e => setTee(tee.id, { name: e.target.value })} /></label>
        <label>Colour<input type="color" value={tee.color ?? '#ffffff'} onChange={e => setTee(tee.id, { color: e.target.value })} /></label>
        <NumberField label="Rating (50–90)" min={50} max={90} step={0.1} value={tee.rating} onChange={rating => setTee(tee.id, { rating })} />
        <NumberField label="Slope (55–155)" min={55} max={155} value={tee.slope} onChange={slope => setTee(tee.id, { slope })} />
        <NumberField label="Total yardage" min={0} max={10000} value={tee.yardage} onChange={yardage => setTee(tee.id, { yardage })} />
        <label>Default tee<input type="radio" name={`default-${course.id}`} checked={(course.defaultTeeId ?? course.tees[0].id) === tee.id} onChange={() => onChange({ ...course, defaultTeeId: tee.id })} /></label>
      </div>
      <details className="details"><summary>Hole yardages</summary><div className="grid2">{course.holes.map((h, i) => <NumberField key={h.number} label={`Hole ${h.number} yards`} min={0} max={1000} value={tee.holeYardages[i] ?? null} onChange={yards => setTee(tee.id, { holeYardages: course.holes.map((_, j) => j === i ? yards : tee.holeYardages[j] ?? null) })} />)}</div></details>
    </details>)}
    <button onClick={() => onChange({ ...course, tees: [...course.tees, { id: randomId(), name: '', color: null, rating: null, slope: null, yardage: null, holeYardages: Array(18).fill(null) }] })}>Add tee</button>
    <details className="details"><summary>Holes · par &amp; stroke index</summary>
      <p className="muted">Stroke index (handicap) must be unique from 1 to 18.</p>
      {course.holes.map((hole, i) => <div className="course-hole" key={hole.number}>
        <strong>{hole.number}</strong>
        <NumberField label="Par" value={hole.par} min={3} max={6} onChange={par => onChange({ ...course, holes: course.holes.map((h, j) => j === i ? { ...h, par } : h) })} />
        <NumberField label="SI" value={hole.strokeIndex} min={1} max={18} onChange={strokeIndex => onChange({ ...course, holes: course.holes.map((h, j) => j === i ? { ...h, strokeIndex } : h) })} />
      </div>)}
    </details>
  </div>;
}