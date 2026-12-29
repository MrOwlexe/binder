import React, { useState } from 'react';
import { getLanguage, LOCALES, msg, plural, t } from '../../shared/i18n.mjs';
import { AVERAGE_SPEED, duration, lastDays, summarize, TYPING_SPEEDS } from '../../shared/stats.mjs';
import { snippetTitle } from '../../shared/templates.mjs';
import { Hero } from '../components/Hero.jsx';
import { Keycap, useToast } from '../components/ui.jsx';
import { api } from '../lib/api.js';

const PERIODS = [[1, msg('Today')], [7, msg('7 days')], [30, msg('30 days')], [0, msg('All time')]];
const CHART_DAYS = 14;

/** Кругла верхня межа осі, щоб поділки читалися: 5 хв, 10 хв, 30 хв, 1 год… */
function niceTop(seconds) {
  const steps = [10, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 14400, 28800, 57600];
  return steps.find((step) => step >= seconds) || Math.ceil(seconds / 36000) * 36000;
}

function DayChart({ days }) {
  const [active, setActive] = useState(null);
  const top = niceTop(Math.max(...days.map((day) => day.saved)));
  const locale = LOCALES[getLanguage()];
  const shown = active === null ? null : days[active];
  return (
    <div className="day-chart" onPointerLeave={() => setActive(null)}>
      <div className="day-axis" aria-hidden="true">{[top, top / 2, 0].map((value) => <span key={value}>{value ? duration(value) : 0}</span>)}</div>
      <ol className="day-bars">
        {days.map((day, index) => {
          const name = day.date.toLocaleDateString(locale, { day: 'numeric', month: 'long' });
          return (
            <li key={index} tabIndex={0} className={active === index ? 'active' : ''} onPointerEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}
              aria-label={`${name}: ${duration(day.saved)}, ${plural(day.templates, 'template')}, ${plural(day.automations, 'automation')}`}>
              <i style={{ height: `${(day.saved / top) * 100}%` }} />
              {(index === days.length - 1 || (days.length - 1 - index) % 3 === 0) && <span>{index === days.length - 1 ? t('Today') : day.date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}</span>}
            </li>
          );
        })}
      </ol>
      {shown && (
        <div className="chart-tip" style={{ '--at': (active + 0.5) / days.length }}>
          <b>{duration(shown.saved)}</b>
          <span>{shown.date.toLocaleDateString(locale, { day: 'numeric', month: 'long' })}</span>
          <span>{plural(shown.templates, 'template')}, {plural(shown.automations, 'automation')}</span>
        </div>
      )}
    </div>
  );
}

function Favorites({ title, uses, nameOf, empty }) {
  const top = Object.entries(uses || {}).map(([id, count]) => ({ id, count, ...nameOf(id) })).filter((item) => item.name).sort((left, right) => right.count - left.count).slice(0, 5);
  return (
    <section className="block">
      <h3>{title}</h3>
      {top.length ? (
        <ol className="favorites">
          {top.map((item) => (
            <li key={item.id}>
              {item.code ? <Keycap>{item.code}</Keycap> : <span />}
              <span>{item.name}</span>
              <b>{t('{count}×', { count: item.count })}</b>
            </li>
          ))}
        </ol>
      ) : <p className="muted">{empty}</p>}
    </section>
  );
}

export function Stats({ stats, settings, snippets, automations }) {
  const toast = useToast();
  const [period, setPeriod] = useState(0);
  const speed = settings.typingSpeed;
  const all = summarize(stats, { speed });
  const total = summarize(stats, { speed, days: period });
  const used = all.templates + all.automations > 0;
  return (
    <>
      <Hero lit={duration(all.saved)} dim={t('saved for you')} />
      <div className="page">
        <section className="block">
          <div className="block-head">
            <div className="segments" role="group" aria-label={t('Period')}>
              {PERIODS.map(([days, label]) => <button type="button" key={days} aria-pressed={period === days} onClick={() => setPeriod(days)}>{t(label)}</button>)}
            </div>
            {stats.since && <span className="muted">{t('Counting since {date}', { date: new Date(`${stats.since}T12:00`).toLocaleDateString(LOCALES[getLanguage()], { dateStyle: 'long' }) })}</span>}
          </div>
          <dl className="totals">
            <div><dt>{t('Time saved')}</dt><dd>{duration(total.saved)}</dd></div>
            <div><dt>{t('Templates inserted')}</dt><dd>{total.templates}</dd></div>
            <div><dt>{t('Automations completed')}</dt><dd>{total.automations}</dd></div>
          </dl>
        </section>
        {used ? (
          <>
            <section className="block">
              <h3>{t('Time saved over the last 14 days')}</h3>
              <DayChart days={lastDays(stats, CHART_DAYS, { speed })} />
            </section>
            <div className="favorite-columns">
              <Favorites title={t('Most used templates')} uses={stats.templates} empty={t('None yet')} nameOf={(id) => {
                const snippet = snippets.find((item) => item.id === id);
                return { name: snippet && snippetTitle(snippet), code: snippet?.trigger };
              }} />
              <Favorites title={t('Most used automations')} uses={stats.automations} empty={t('None yet')} nameOf={(id) => {
                const automation = automations.find((item) => item.id === id);
                return { name: automation && (automation.name || t('Untitled')), code: automation?.trigger };
              }} />
            </div>
          </>
        ) : <p className="empty">{t('Insert a template or run an automation, and the first saved seconds will appear here.')}</p>}
        <div className="setting">
          <div>
            <strong>{t('Typing speed to compare with')}</strong>
            <p>{t('An average person types about 40 words per minute. Templates save the time of typing their text, automations also save the clicks. This is an estimate. Binder keeps only the numbers, never the texts.')}</p>
          </div>
          <select aria-label={t('Typing speed to compare with')} value={speed} onChange={(event) => api.saveSettings({ typingSpeed: Number(event.target.value) }).catch(toast)}>
            {TYPING_SPEEDS.map((words) => <option key={words} value={words}>{words === AVERAGE_SPEED ? t('{words} words/min (average)', { words }) : t('{words} words/min', { words })}</option>)}
          </select>
        </div>
      </div>
    </>
  );
}
