import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { downloadCsv } from './utils/csvExport.js';

const API_URL = 'http://localhost:5000/api'
const ENVIRONMENTS = ['dev', 'staging', 'prod']

async function request(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })

  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || `Request failed (${response.status})`)
  }

  if (response.status === 204) return null
  return response.json()
}

function getArray(data, label) {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.data)) return data.data
  throw new Error(`The ${label} response was not a list.`)
}

function formatCost(value) {
  const amount = Number(value) || 0
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(amount)
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    // UTC so the displayed date matches the backend's UTC start-of-day rule.
    : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date)
}

const EXPIRY_STATUS_META = {
  active: { label: 'Active', className: 'status-active' },
  'expiring-soon': { label: 'Expiring Soon', className: 'status-expiring-soon' },
  expired: { label: 'Expired', className: 'status-expired' },
}

// Three-way status from the backend's computed fields, falling back to the
// legacy isExpired boolean when expiryStatus is absent (older payloads).
function getExpiryStatus(resource) {
  if (resource?.expiryStatus && EXPIRY_STATUS_META[resource.expiryStatus]) return resource.expiryStatus
  return resource?.isExpired ? 'expired' : 'active'
}

function formatDaysRemaining(resource) {
  if (!resource?.expiryDate) return 'No expiry'
  const days = resource.daysRemaining
  if (typeof days !== 'number' || !Number.isFinite(days)) return ''
  if (days === 0) return 'Expires today'
  if (days === 1) return 'in 1 day'
  if (days > 1) return `in ${days} days`
  if (days === -1) return 'Expired 1 day ago'
  return `Expired ${Math.abs(days)} days ago`
}

function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
    chart: <><path d="M3 3v18h18" /><path d="m7 14 4-4 4 3 6-7" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    cloud: <><path d="M7.5 18a4.5 4.5 0 1 1 .8-8.9A6 6 0 0 1 20 11a3.5 3.5 0 0 1-.5 7H7.5Z" /></>,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m4 4v7m6-7v7" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3" /></>,
    download: <><path d="M12 3v12m0 0 4-4m-4 4-4-4" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></>,
    pulse: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
    wallet: <><path d="M3 7a2 2 0 0 1 2-2h13v3" /><path d="M3 7v10a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z" /><path d="M16.5 14h.01" /></>,
    sparkles: <><path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" /></>,
  }
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

// --- CSV export helpers (real loaded API data; escaping/formula safety
// lives in ./utils/csvExport.js and is covered by its own tests) -------------

function csvDateStamp() {
  return new Date().toISOString().slice(0, 10)
}

const RESOURCE_CSV_HEADERS = ['Resource Name', 'Owner', 'Environment', 'Monthly Cost (USD)', 'Expiry Date', 'Expiry Status', 'Days Remaining']

function resourceCsvRow(resource) {
  return [
    resource.name || 'Unnamed resource',
    resource.owner || 'Unassigned',
    resource.environment || '',
    Number(resource.cost) || 0,
    resource.expiryDate ? new Date(resource.expiryDate).toISOString().slice(0, 10) : '',
    EXPIRY_STATUS_META[getExpiryStatus(resource)].label,
    resource.daysRemaining === null || resource.daysRemaining === undefined ? '' : resource.daysRemaining,
  ]
}

function exportResourcesCsv(items, filename) {
  downloadCsv(filename, RESOURCE_CSV_HEADERS, items.map(resourceCsvRow))
}

function formatDateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(date)
}

function snapshotSummary(activity) {
  if (activity.action === 'created') return 'Resource created'
  if (activity.action === 'deleted') return 'Resource deleted'
  const before = activity.before || {}
  const after = activity.after || {}
  const labels = { name: 'name', owner: 'owner', environment: 'environment', cost: 'monthly cost', expiryDate: 'expiry date' }
  const changed = Object.keys(labels).filter(field => {
    const a = before[field] instanceof Date ? before[field].toISOString() : before[field]
    const b = after[field] instanceof Date ? after[field].toISOString() : after[field]
    return a !== b
  })
  return changed.length ? `Changed: ${changed.map(field => labels[field]).join(', ')}` : 'No field changes'
}

function PriorityBadge({ priority }) {
  const className = priority === 'High' ? 'priority-high' : priority === 'Medium' ? 'priority-medium' : 'priority-low'
  return <span className={`priority-badge ${className}`}>{priority}</span>
}

function MetricCard({ label, value, note, icon, tone, loading, unavailable = false }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}><Icon name={icon} size={19} /></div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{loading ? <span className="skeleton skeleton-number" /> : unavailable ? '—' : value}</div>
      <div className="metric-note">{note}</div>
    </article>
  )
}

function StatusBadge({ resource }) {
  const status = getExpiryStatus(resource)
  const meta = EXPIRY_STATUS_META[status]
  return <span className={`status-badge ${meta.className}`}><span />{meta.label}</span>
}

function DistributionChart({ resources }) {
  const counts = ENVIRONMENTS.map(environment => ({
    environment,
    count: resources.filter(resource => resource.environment === environment).length,
  }))
  const total = resources.length
  const colors = ['#7c6cf2', '#41c9b4', '#f4ad5e']
  const segments = counts.reduce((result, item, index) => {
    const percentage = total ? (item.count / total) * 100 : 0
    const offset = result.length ? result[result.length - 1].offset + result[result.length - 1].percentage : 0
    const segment = { ...item, percentage, offset, color: colors[index] }
    return [...result, segment]
  }, [])

  return (
    <div className="distribution-wrap">
      <div className="donut" style={{ background: total ? `conic-gradient(${segments.map(segment => `${segment.color} ${segment.offset}% ${segment.offset + segment.percentage}%`).join(', ')})` : '#263249' }}>
        <div className="donut-center"><strong>{total}</strong><span>resources</span></div>
      </div>
      <div className="legend">
        {segments.map(segment => (
          <div className="legend-row" key={segment.environment}>
            <span className="legend-label"><i style={{ backgroundColor: segment.color }} />{segment.environment}</span>
            <span>{segment.count}<small>{total ? ` · ${Math.round(segment.percentage)}%` : ''}</small></span>
          </div>
        ))}
      </div>
    </div>
  )
}

function CostChart({ costs }) {
  const maxCost = Math.max(1, ...costs.map(item => Number(item.total) || 0))
  if (!costs.length) return <div className="chart-empty">Owner cost data will appear here.</div>
  return (
    <div className="cost-chart">
      {costs.slice(0, 5).map((item, index) => (
        <div className="cost-chart-row" key={item.owner || index}>
          <div className="bar-label">{item.owner || 'Unassigned'}</div>
          <div className="bar-track">
            <span className="bar-active" style={{ width: `${((Number(item.active) || 0) / maxCost) * 100}%` }} />
            <span className="bar-expired" style={{ width: `${((Number(item.expired) || 0) / maxCost) * 100}%` }} />
          </div>
          <div className="bar-total">{formatCost(item.total)}</div>
        </div>
      ))}
      <div className="bar-legend"><span><i className="active-dot" />Active</span><span><i className="expired-dot" />Expired</span></div>
    </div>
  )
}

function ResourceModal({ resource, onClose, onSave, saving }) {
  const [form, setForm] = useState({
    name: resource?.name || '',
    owner: resource?.owner || '',
    environment: resource?.environment || 'dev',
    cost: resource?.cost ?? '',
    expiryDate: resource?.expiryDate ? new Date(resource.expiryDate).toISOString().slice(0, 10) : '',
  })
  const [formError, setFormError] = useState('')

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    setFormError('')
    if (!form.name.trim() || !form.owner.trim() || form.cost === '') {
      setFormError('Please complete every field before saving.')
      return
    }
    const cost = Number(form.cost)
    if (!Number.isFinite(cost) || cost < 0) {
      setFormError('Cost must be a valid non-negative number.')
      return
    }
    await onSave({ ...form, name: form.name.trim(), owner: form.owner.trim(), cost, expiryDate: form.expiryDate || null })
  }

  return (
    <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="resource-modal-title">
        <div className="modal-heading">
          <div><span className="eyebrow">{resource ? 'RESOURCE DETAILS' : 'NEW RESOURCE'}</span><h2 id="resource-modal-title">{resource ? 'Edit resource' : 'Add a resource'}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><Icon name="close" /></button>
        </div>
        <form onSubmit={submit}>
          <label>Resource name<input autoFocus value={form.name} onChange={event => update('name', event.target.value)} placeholder="e.g. Production API" /></label>
          <div className="form-grid">
            <label>Owner<input value={form.owner} onChange={event => update('owner', event.target.value)} placeholder="Team or owner" /></label>
            <label>Environment<select value={form.environment} onChange={event => update('environment', event.target.value)}>{ENVIRONMENTS.map(environment => <option key={environment} value={environment}>{environment}</option>)}</select></label>
          </div>
          <div className="form-grid">
            <label>Monthly cost<input type="number" min="0" step="0.01" value={form.cost} onChange={event => update('cost', event.target.value)} placeholder="0.00" /></label>
            <label>Expiry date (optional)<input type="date" value={form.expiryDate} onChange={event => update('expiryDate', event.target.value)} /></label>
          </div>
          {formError && <p className="inline-error">{formError}</p>}
          <div className="modal-actions"><button type="button" className="button button-muted" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Saving…' : resource ? 'Save changes' : 'Add resource'}</button></div>
        </form>
      </section>
    </div>
  )
}

function ExpirySummary({ resources, loading, hasError, onViewAll, onRetry, exportDisabled = false }) {
  const expiringSoon = useMemo(
    () =>
      resources
        .filter(resource => getExpiryStatus(resource) === 'expiring-soon')
        .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate)),
    [resources],
  )
  const soonest = expiringSoon.slice(0, 5)
  const totalCost = expiringSoon.reduce((sum, resource) => sum + (Number(resource.cost) || 0), 0)
  const nextExpiry = expiringSoon[0] || null

  return (
    <article className="panel expiry-summary" aria-label="Upcoming expiry summary">
      <div className="panel-heading expiry-summary-heading">
        <div className="expiry-summary-title"><span className="panel-icon expiry-summary-icon"><Icon name="clock" size={16} /></span><div><h2>Expiring soon</h2><p>Resources expiring within the next 7 days</p></div></div>
        <span className="panel-heading-actions">
          {expiringSoon.length > 0 && <button className="text-button" onClick={onViewAll}>View all</button>}
          <button className="button button-outline export-button" disabled={exportDisabled || expiringSoon.length === 0} onClick={() => exportResourcesCsv(expiringSoon, `cloudsweep-expiring-soon-${csvDateStamp()}.csv`)}><Icon name="download" size={14} /> Export</button>
          <button className="button button-outline export-button" disabled={exportDisabled} onClick={() => exportResourcesCsv(resources.filter(resource => getExpiryStatus(resource) === 'expired'), `cloudsweep-expired-${csvDateStamp()}.csv`)}><Icon name="download" size={14} /> Export expired</button>
        </span>
      </div>
      {loading ? (
        <div className="chart-loading"><span className="spinner" />Checking upcoming expiries…</div>
      ) : hasError && resources.length === 0 ? (
        <div className="compact-empty expiry-summary-state"><span className="expiry-summary-state-icon expiry-summary-state-icon-error"><Icon name="bell" size={18} /></span><p>Upcoming expiry data is unavailable right now.</p><button className="text-button" onClick={onRetry}>Retry</button></div>
      ) : expiringSoon.length === 0 ? (
        <div className="compact-empty expiry-summary-state"><span className="expiry-summary-state-icon expiry-summary-state-icon-ok"><Icon name="cloud" size={18} /></span><p>Nothing expiring in the next 7 days.</p></div>
      ) : (
        <>
          <div className="expiry-summary-stats">
            <div className="expiry-stat"><span className="expiry-stat-value">{expiringSoon.length}</span><span className="expiry-stat-label">Expiring within 7 days</span></div>
            <div className="expiry-stat"><span className="expiry-stat-value">{formatCost(totalCost)}</span><span className="expiry-stat-label">Monthly cost at risk</span></div>
            <div className="expiry-stat"><span className="expiry-stat-value">{formatDate(nextExpiry.expiryDate)}</span><span className="expiry-stat-label">Next expiry ({formatDaysRemaining(nextExpiry)})</span></div>
          </div>
          <ul className="expiry-summary-list">
            {soonest.map(resource => (
              <li key={resource._id || resource.id || resource.name}>
                <span className={'environment-tag env-' + resource.environment}>{resource.environment || '—'}</span>
                <span className="expiry-summary-name">{resource.name || 'Unnamed resource'}</span>
                <span className="expiry-summary-meta">{formatDate(resource.expiryDate)} · {formatDaysRemaining(resource)}</span>
                <span className="expiry-summary-cost">{formatCost(resource.cost)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  )
}

function RecommendationsPanel({ data, loading, hasError, hasData, onRetry }) {
  const recommendations = data?.recommendations || []
  const summary = data?.summary || null
  const exportDisabled = !hasData || recommendations.length === 0

  function exportCsv() {
    downloadCsv(
      `cloudsweep-recommendations-${csvDateStamp()}.csv`,
      ['Priority', 'Resource Name', 'Owner', 'Environment', 'Monthly Cost (USD)', 'Recommendation Reason', 'Suggested Action', 'Potential Monthly Saving (USD)', 'Potential Annual Saving (USD)', 'Expiry Status', 'Expiry Date', 'Days Remaining'],
      recommendations.map(rec => [
        rec.priority,
        rec.resourceName,
        rec.owner,
        rec.environment,
        Number(rec.monthlyCostUsd) || 0,
        rec.reason,
        rec.suggestedAction,
        Number(rec.potentialMonthlySavingsUsd) || 0,
        Number(rec.potentialAnnualSavingsUsd) || 0,
        EXPIRY_STATUS_META[rec.expiryStatus]?.label || rec.expiryStatus || '',
        rec.expiryDate ? new Date(rec.expiryDate).toISOString().slice(0, 10) : '',
        rec.daysRemaining === null || rec.daysRemaining === undefined ? '' : rec.daysRemaining,
      ]),
    )
  }

  return (
    <article className="panel recommendations-panel" id="recommendations" aria-label="Smart cost recommendations">
      <div className="panel-heading">
        <div><h2>Smart cost recommendations</h2><p>Rule-based review of expiry and monthly cost. Production savings are never counted.</p></div>
        <button className="button button-outline export-button" disabled={exportDisabled} onClick={exportCsv}><Icon name="download" size={14} /> Export CSV</button>
      </div>
      {loading ? (
        <div className="chart-loading"><span className="spinner" />Analysing costs…</div>
      ) : hasError && !hasData ? (
        <div className="compact-empty"><p>Recommendations are unavailable right now.</p><button className="text-button" onClick={onRetry}>Retry</button></div>
      ) : recommendations.length === 0 ? (
        <div className="compact-empty">No cost recommendations right now. Nothing expired, and no non-production resource is at or above the review thresholds.</div>
      ) : (
        <>
          {summary && (
            <div className="expiry-summary-stats recommendations-stats">
              <div className="expiry-stat"><span className="expiry-stat-value">{summary.total}</span><span className="expiry-stat-label">Recommendations ({summary.byPriority?.High || 0} high · {summary.byPriority?.Medium || 0} medium · {summary.byPriority?.Low || 0} low)</span></div>
              <div className="expiry-stat"><span className="expiry-stat-value">{formatCost(summary.potentialMonthlySavingsUsd)}/mo</span><span className="expiry-stat-label">Potential monthly savings (expired non-production only)</span></div>
              <div className="expiry-stat"><span className="expiry-stat-value">{formatCost(summary.potentialAnnualSavingsUsd)}/yr</span><span className="expiry-stat-label">Potential annual savings · flag threshold {formatCost(summary.highCostThresholdUsd)}/mo</span></div>
            </div>
          )}
          <ul className="recommendations-list">
            {recommendations.map((rec, index) => (
              <li key={rec.resourceId || `${rec.resourceName}-${index}`}>
                <PriorityBadge priority={rec.priority} />
                <span className="recommendation-main">
                  <span className="recommendation-name">{rec.resourceName || 'Unnamed resource'} <span className="recommendation-owner">· {rec.owner || 'Unassigned'}</span></span>
                  <span className="recommendation-reason">{rec.reason} {rec.suggestedAction}</span>
                </span>
                <span className={'environment-tag env-' + rec.environment}>{rec.environment || '—'}</span>
                <span className="recommendation-cost">
                  <span>{formatCost(rec.monthlyCostUsd)}/mo</span>
                  <small>{Number(rec.potentialMonthlySavingsUsd) > 0 ? `save ${formatCost(rec.potentialMonthlySavingsUsd)}/mo` : 'review only'}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  )
}

function BudgetPanel({ budget, loading, hasError, hasData, onSaveBudget, savingBudget, onRetry }) {
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState('')
  const [formError, setFormError] = useState('')
  const configured = Boolean(budget?.configured)
  const formDisabled = !hasData

  async function submit(event) {
    event.preventDefault()
    setFormError('')
    const value = Number(amount)
    if (amount.trim() === '' || !Number.isFinite(value) || value <= 0) {
      setFormError('Enter a monthly budget greater than $0.')
      return
    }
    const saved = await onSaveBudget(value)
    if (saved) {
      setEditing(false)
      setAmount('')
    }
  }

  const barPercent = configured && budget.percentageUsed !== null
    ? Math.min(100, Math.max(0, budget.percentageUsed))
    : 0
  const barClass = budget?.status === 'exceeded' ? 'budget-bar-fill-exceeded' : budget?.status === 'warning' ? 'budget-bar-fill-warning' : 'budget-bar-fill-ok'
  const statusLabel = !configured
    ? 'Not configured'
    : budget.status === 'under-budget'
      ? 'Under budget'
      : budget.status === 'warning'
        ? 'Warning — approaching budget'
        : 'Over budget'

  return (
    <article className="panel budget-panel" id="budget" aria-label="Monthly budget">
      <div className="panel-heading">
        <div><h2>Monthly budget</h2><p>Estimated monthly cost against your configured budget</p></div>
        <span className="panel-icon"><Icon name="wallet" /></span>
      </div>
      {loading ? (
        <div className="chart-loading"><span className="spinner" />Loading budget…</div>
      ) : hasError && !hasData ? (
        <div className="compact-empty"><p>Budget data is unavailable right now.</p><button className="text-button" onClick={onRetry}>Retry</button></div>
      ) : (
        <>
          <div className="expiry-summary-stats budget-stats">
            <div className="expiry-stat"><span className="expiry-stat-value">{formatCost(budget?.totalMonthlySpendUsd)}</span><span className="expiry-stat-label">Estimated monthly cost</span></div>
            <div className="expiry-stat"><span className="expiry-stat-value">{configured ? formatCost(budget.monthlyBudgetUsd) : '—'}</span><span className="expiry-stat-label">Monthly budget</span></div>
            <div className="expiry-stat"><span className="expiry-stat-value">{configured ? `${budget.percentageUsed}%` : '—'}</span><span className="expiry-stat-label">Budget used</span></div>
          </div>
          {configured && (
            <>
              <div className="budget-bar" role="progressbar" aria-valuenow={Math.round(barPercent)} aria-valuemin="0" aria-valuemax="100" aria-label={statusLabel}>
                <span className={`budget-bar-fill ${barClass}`} style={{ width: `${barPercent}%` }} />
              </div>
              <div className="budget-status-row">
                <span className={`budget-status budget-status-${budget.status}`}>{statusLabel}</span>
                {budget.status === 'exceeded'
                  ? <span className="budget-note">{formatCost(budget.excessAmountUsd)} over budget</span>
                  : <span className="budget-note">{formatCost(budget.remainingBudgetUsd)} remaining</span>}
              </div>
            </>
          )}
          {!configured && <p className="budget-note">No monthly budget configured yet. Set one to get utilisation and warning thresholds.</p>}
          {editing || !configured ? (
            <form className="budget-form" onSubmit={submit}>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                disabled={formDisabled}
                onChange={event => setAmount(event.target.value)}
                placeholder={configured ? String(budget.monthlyBudgetUsd) : 'e.g. 5000'}
                aria-label="Monthly budget in USD"
              />
              <button type="submit" className="button button-primary" disabled={formDisabled || savingBudget}>{savingBudget ? 'Saving…' : configured ? 'Save budget' : 'Set budget'}</button>
              {configured && <button type="button" className="button button-muted" onClick={() => { setEditing(false); setFormError('') }}>Cancel</button>}
            </form>
          ) : (
            <button className="button button-outline" disabled={formDisabled} onClick={() => { setAmount(String(budget.monthlyBudgetUsd)); setEditing(true) }}>Edit budget</button>
          )}
          {formError && <p className="inline-error">{formError}</p>}
        </>
      )}
    </article>
  )
}

function ActivityPanel({ activities, page, total, totalPages, loading, hasError, filter, nameSearch, onFilterChange, onNameSearchChange, onPageChange, onRetry }) {
  const actionMeta = {
    created: { label: 'Created', icon: 'plus' },
    updated: { label: 'Updated', icon: 'edit' },
    deleted: { label: 'Deleted', icon: 'trash' },
  }

  return (
    <section className="panel activity-panel" id="activity" aria-label="Activity history">
      <div className="panel-heading">
        <div><h2>Activity history</h2><p>Successful resource creations, updates, and deletions — newest first</p></div>
        <span className="panel-icon"><Icon name="pulse" /></span>
      </div>
      <div className="toolbar activity-toolbar">
        <label className="filter-select"><span>Action</span><select value={filter} onChange={event => onFilterChange(event.target.value)} aria-label="Filter activities by action"><option value="all">All actions</option><option value="created">Created</option><option value="updated">Updated</option><option value="deleted">Deleted</option></select></label>
        <label className="search-box activity-search"><Icon name="search" size={17} /><input value={nameSearch} onChange={event => onNameSearchChange(event.target.value)} placeholder="Search by resource name…" aria-label="Search activities by resource name" /></label>
      </div>
      {loading ? (
        <div className="table-loading"><span className="spinner" />Loading activity history…</div>
      ) : hasError && activities.length === 0 ? (
        <div className="compact-empty"><p>Activity history is unavailable right now.</p><button className="text-button" onClick={onRetry}>Retry</button></div>
      ) : activities.length === 0 ? (
        <div className="compact-empty">No activity recorded yet. Creates, edits, and deletions will appear here.</div>
      ) : (
        <ul className="activity-list">
          {activities.map(activity => {
            const meta = actionMeta[activity.action] || { label: activity.action, icon: 'pulse' }
            return (
              <li key={activity._id || `${activity.resourceId}-${activity.createdAt}`}>
                <span className={`activity-icon activity-${activity.action}`}><Icon name={meta.icon} size={15} /></span>
                <span className="activity-main">
                  <strong>{activity.resourceName || 'Unnamed resource'}</strong>
                  <small>{meta.label} · {snapshotSummary(activity)}</small>
                </span>
                <span className={'environment-tag env-' + activity.environment}>{activity.environment || '—'}</span>
                <span className="activity-time">{formatDateTime(activity.createdAt)}</span>
              </li>
            )
          })}
        </ul>
      )}
      <div className="activity-footer">
        <span className="activity-notice">Activity history is operational history only and is not an authenticated or tamper-proof audit trail.</span>
        <span className="activity-pagination">
          <button className="button button-outline pagination-button" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
          <span>Page {page} of {Math.max(totalPages, 1)}{total > 0 ? ` · ${total} activities` : ''}</span>
          <button className="button button-outline pagination-button" disabled={loading || totalPages === 0 || page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</button>
        </span>
      </div>
    </section>
  )
}

function NotificationBell({ resources, loading, hasError, onRetry, onSelectAlert }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  const expired = useMemo(
    () => resources.filter(resource => getExpiryStatus(resource) === 'expired').sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate)),
    [resources],
  )
  const expiringSoon = useMemo(
    () => resources.filter(resource => getExpiryStatus(resource) === 'expiring-soon').sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate)),
    [resources],
  )
  const alertCount = expired.length + expiringSoon.length
  const badgeLabel = alertCount > 99 ? '99+' : String(alertCount)

  useEffect(() => {
    if (!open) return undefined
    function onPointerDown(event) {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false)
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function renderRows(items) {
    return items.map(resource => (
      <li key={resource._id || resource.id || resource.name}>
        <button
          type="button"
          className="notification-row"
          onClick={() => { setOpen(false); onSelectAlert(resource) }}
        >
          <span className="notification-avatar">{(resource.name || '?').slice(0, 1).toUpperCase()}</span>
          <span className="notification-row-main">
            <strong>{resource.name || 'Unnamed resource'}</strong>
            <small>{resource.owner || 'Unassigned'} · {resource.environment || '—'} · {formatCost(resource.cost)}/mo</small>
          </span>
          <span className="notification-row-side">
            <StatusBadge resource={resource} />
            <small>{formatDaysRemaining(resource)}</small>
          </span>
        </button>
      </li>
    ))
  }

  return (
    <div className="notification-wrap" ref={wrapRef}>
      <button
        type="button"
        className="icon-button notification-button"
        aria-label={alertCount > 0 ? 'Expiry alerts: ' + alertCount : 'Expiry alerts: none'}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <Icon name="bell" />
        {alertCount > 0 && <span className="notification-count">{badgeLabel}</span>}
      </button>
      {open && (
        <div className="notification-dropdown" aria-label="Expiry alerts">
          <div className="notification-dropdown-head">
            <strong>Expiry alerts</strong>
            <span>{alertCount} active {alertCount === 1 ? 'alert' : 'alerts'}</span>
          </div>
          {loading ? (
            <div className="chart-loading"><span className="spinner" />Checking expiry alerts…</div>
          ) : hasError && resources.length === 0 ? (
            <div className="notification-state">
              <p>Expiry alerts are unavailable right now.</p>
              <button className="text-button" onClick={() => { setOpen(false); onRetry() }}>Retry</button>
            </div>
          ) : alertCount === 0 ? (
            <div className="notification-state">No expiry alerts — nothing expired or expiring soon.</div>
          ) : (
            <div className="notification-sections">
              {expired.length > 0 && (
                <section>
                  <h3>Expired</h3>
                  <ul>{renderRows(expired)}</ul>
                </section>
              )}
              {expiringSoon.length > 0 && (
                <section>
                  <h3>Expiring soon</h3>
                  <ul>{renderRows(expiringSoon)}</ul>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function DeleteModal({ resource, onClose, onConfirm, deleting }) {
  const production = resource.environment === 'prod'
  return (
    <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
        <div className="confirm-symbol"><Icon name="trash" size={22} /></div>
        <h2 id="delete-title">Delete {resource.name}?</h2>
        <p>This action cannot be undone. {production && 'This is a production resource; confirm below to authorize its deletion.'}</p>
        <div className="modal-actions"><button className="button button-muted" onClick={onClose}>Keep resource</button><button className="button button-danger" onClick={onConfirm} disabled={deleting}>{deleting ? 'Deleting…' : production ? 'Confirm production deletion' : 'Delete resource'}</button></div>
      </section>
    </div>
  )
}

function App() {
  const [resources, setResources] = useState([])
  const [expiredResources, setExpiredResources] = useState([])
  const [ownerCosts, setOwnerCosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [connectionState, setConnectionState] = useState('loading') // 'loading' | 'connected' | 'disconnected'
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [environmentFilter, setEnvironmentFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modalResource, setModalResource] = useState(null)
  const [showResourceModal, setShowResourceModal] = useState(false)
  const [deleteResource, setDeleteResource] = useState(null)
  const [recommendationsData, setRecommendationsData] = useState(null)
  const [budget, setBudget] = useState(null)
  const [savingBudget, setSavingBudget] = useState(false)
  const [activities, setActivities] = useState([])
  const [activityPage, setActivityPage] = useState(1)
  const [activityLimit] = useState(10)
  const [activityTotal, setActivityTotal] = useState(0)
  const [activityTotalPages, setActivityTotalPages] = useState(0)
  const [activityFilter, setActivityFilter] = useState('all')
  const [activityNameSearch, setActivityNameSearch] = useState('')
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState(false)
  const [activityWarning, setActivityWarning] = useState('')
  // Latest activity paging/filter state for callbacks that must not change
  // identity (60s refresh, mount load). A sequence counter guards against
  // slow earlier responses overwriting newer search results.
  const activityStateRef = useRef({ page: 1, filter: 'all', name: '' })
  const activityRequestRef = useRef(0)

  const loadActivities = useCallback(async (page = 1, filter = 'all', name = '') => {
    const requestId = (activityRequestRef.current += 1)
    activityStateRef.current = { page, filter, name }
    setActivityLoading(true)
    setActivityError(false)
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(activityLimit) })
      if (filter && filter !== 'all') params.set('action', filter)
      if (name && name.trim()) params.set('resourceName', name.trim())
      const data = await request(`/activities?${params.toString()}`)
      if (requestId !== activityRequestRef.current) return data // stale response
      setActivities(Array.isArray(data?.activities) ? data.activities : [])
      setActivityPage(Number(data?.page) || page)
      setActivityTotal(Number(data?.total) || 0)
      setActivityTotalPages(Number(data?.totalPages) || 0)
      return data
    } catch {
      if (requestId === activityRequestRef.current) setActivityError(true)
      return null
    } finally {
      if (requestId === activityRequestRef.current) setActivityLoading(false)
    }
  }, [activityLimit])

  const loadDashboard = useCallback(async (background = false) => {
    if (background) setRefreshing(true)
    else setLoading(true)
    setError('')
    try {
      const [resourceData, expiredData, costData, recommendationData, budgetData] = await Promise.all([
        request('/resources'),
        request('/expired-resources'),
        request('/costs/grouped-by-owner'),
        request('/costs/recommendations'),
        request('/budget'),
      ])
      setResources(getArray(resourceData, 'resources'))
      setExpiredResources(getArray(expiredData, 'expired resources'))
      setOwnerCosts(getArray(costData, 'grouped costs'))
      setRecommendationsData(recommendationData && typeof recommendationData === 'object' ? recommendationData : null)
      setBudget(budgetData && typeof budgetData === 'object' ? budgetData : null)
      setConnectionState('connected')
      const current = activityStateRef.current
      await loadActivities(current.page, current.filter, current.name)
    } catch (loadError) {
      setConnectionState('disconnected')
      setError(loadError.message || 'Unable to load dashboard data.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [loadActivities])

  useEffect(() => {
    const timer = window.setTimeout(() => loadDashboard(), 0)
    return () => window.clearTimeout(timer)
  }, [loadDashboard])
  useEffect(() => {
    const intervalId = window.setInterval(() => loadDashboard(true), 60000)
    return () => window.clearInterval(intervalId)
  }, [loadDashboard])
  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const nonExpiredResources = resources.filter(resource => !resource.isExpired)
  const totalCost = resources.reduce((sum, resource) => sum + (Number(resource.cost) || 0), 0)
  const expiredCost = expiredResources.reduce((sum, resource) => sum + (Number(resource.cost) || 0), 0)
  const filteredResources = useMemo(() => resources.filter(resource => {
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || `${resource.name || ''} ${resource.owner || ''}`.toLowerCase().includes(query)
    const matchesEnvironment = environmentFilter === 'all' || resource.environment === environmentFilter
    const matchesStatus = statusFilter === 'all' || getExpiryStatus(resource) === statusFilter
    return matchesSearch && matchesEnvironment && matchesStatus
  }), [resources, search, environmentFilter, statusFilter])

  async function saveResource(payload) {
    setSaving(true)
    setError('')
    try {
      const editing = modalResource && modalResource !== 'new'
      const id = modalResource?._id || modalResource?.id
      const saved = await request(editing ? `/resources/${encodeURIComponent(id)}` : '/resources', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      })
      maybeWarnActivityNotRecorded(saved)
      setShowResourceModal(false)
      setModalResource(null)
      setNotice(editing ? 'Resource updated successfully.' : 'Resource added successfully.')
      await loadDashboard(true)
    } catch (saveError) {
      setError(saveError.message || 'Unable to save resource.')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    if (!deleteResource) return
    const production = deleteResource.environment === 'prod'
    setDeleting(true)
    setError('')
    try {
      const id = deleteResource._id || deleteResource.id
      const deleted = await request(`/resources/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        ...(production ? { headers: { 'X-Confirm-Delete': 'true' } } : {}),
      })
      maybeWarnActivityNotRecorded(deleted)
      setDeleteResource(null)
      setNotice('Resource deleted successfully.')
      await loadDashboard(true)
    } catch (deleteError) {
      setError(deleteError.message || 'Unable to delete resource.')
    } finally {
      setDeleting(false)
    }
  }

  function openCreate() {
    setModalResource('new')
    setShowResourceModal(true)
  }

  async function saveBudget(amount) {
    setSavingBudget(true)
    setError('')
    try {
      const updated = await request('/budget', { method: 'PUT', body: JSON.stringify({ monthlyBudgetUsd: amount }) })
      setBudget(updated)
      setNotice('Monthly budget saved.')
      return updated
    } catch (budgetError) {
      setError(budgetError.message || 'Unable to save the monthly budget.')
      return null
    } finally {
      setSavingBudget(false)
    }
  }

  function maybeWarnActivityNotRecorded(result) {
    if (result?.activityRecorded === false) {
      setActivityWarning('Your changes were saved, but the activity log entry could not be recorded. The activity history may be missing this change.')
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="CloudSweep home"><span className="brand-mark"><Icon name="cloud" size={22} /></span><span>cloud<span className="brand-light">sweep</span></span></a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item selected" href="#overview"><Icon name="grid" />Overview</a>
          <a className="nav-item" href="#resources"><Icon name="layers" />Resources<span className="nav-count">{connectionState === 'disconnected' && resources.length === 0 ? '—' : resources.length}</span></a>
          <a className="nav-item" href="#costs"><Icon name="chart" />Cost insights</a>
          <a className="nav-item" href="#recommendations"><Icon name="sparkles" />Recommendations</a>
          <a className="nav-item" href="#budget"><Icon name="wallet" />Budget</a>
          <a className="nav-item" href="#activity"><Icon name="pulse" />Activity</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-status"><span className={connectionState === 'connected' ? 'online-dot' : connectionState === 'disconnected' ? 'online-dot offline-dot' : 'online-dot loading-dot'} /><span>{connectionState === 'connected' ? <><b>All systems operational</b><small>CloudSweep API connected</small></> : connectionState === 'disconnected' ? <><b>API disconnected</b><small>CloudSweep API unavailable</small></> : <><b>Connecting…</b><small>Checking CloudSweep API</small></>}</span></div>
          <div className="profile"><div className="avatar">CS</div><div><b>CloudSweep</b><small>Workspace admin</small></div><span className="profile-menu">•••</span></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <b>Overview</b></div>
          <div className="topbar-actions"><span className="live-indicator"><i className={connectionState === 'connected' ? '' : connectionState === 'disconnected' ? 'offline-dot' : 'loading-dot'} />{connectionState === 'connected' ? 'Live data' : connectionState === 'disconnected' ? 'Disconnected' : 'Connecting…'}</span><NotificationBell resources={resources} loading={loading} hasError={connectionState === 'disconnected'} onRetry={() => loadDashboard(true)} onSelectAlert={alert => { setStatusFilter(getExpiryStatus(alert)); setSearch(''); setEnvironmentFilter('all'); document.getElementById('resources')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} /><div className="avatar avatar-small">CS</div></div>
        </header>

        <div className="page-content" id="overview">
          <section className="welcome-row">
            <div><span className="eyebrow">CLOUD RESOURCE MANAGEMENT</span><h1>Your cloud, in control.</h1><p>Monitor resource health and keep your cloud spend in check.</p></div>
            <button className="button button-primary add-button" onClick={openCreate}><Icon name="plus" size={17} /> Add resource</button>
          </section>

          {error && <div className="alert alert-error" role="alert"><span>{error}</span><button onClick={() => loadDashboard(true)} className="text-button">Try again</button><button className="alert-close" onClick={() => setError('')} aria-label="Dismiss error"><Icon name="close" size={16} /></button></div>}
          {notice && <div className="alert alert-success" role="status"><span className="success-check">✓</span>{notice}<button className="alert-close" onClick={() => setNotice('')} aria-label="Dismiss notification"><Icon name="close" size={16} /></button></div>}
          {activityWarning && <div className="alert alert-warning" role="alert"><Icon name="bell" size={16} /><span>{activityWarning}</span><button className="alert-close" onClick={() => setActivityWarning('')} aria-label="Dismiss activity warning"><Icon name="close" size={16} /></button></div>}

          <section className="metric-grid" aria-label="Resource summary">
            <MetricCard label="Total resources" value={resources.length} note="Across all environments" icon="layers" tone="violet" loading={loading} unavailable={connectionState === 'disconnected' && resources.length === 0} />
            <MetricCard label="Non-Expired Resources" value={nonExpiredResources.length} note="Includes Expiring Soon" icon="cloud" tone="green" loading={loading} unavailable={connectionState === 'disconnected' && resources.length === 0} />
            <MetricCard label="Expired resources" value={expiredResources.length} note="Review for cleanup" icon="bell" tone="orange" loading={loading} unavailable={connectionState === 'disconnected' && expiredResources.length === 0} />
            <MetricCard label="Total monthly cost" value={formatCost(totalCost)} note="Across all resources" icon="chart" tone="blue" loading={loading} unavailable={connectionState === 'disconnected' && resources.length === 0} />
            <MetricCard label="Expired resource cost" value={formatCost(expiredCost)} note="Potential savings" icon="arrow" tone="red" loading={loading} unavailable={connectionState === 'disconnected' && expiredResources.length === 0} />
          </section>

          <ExpirySummary resources={resources} loading={loading} hasError={connectionState === 'disconnected'} exportDisabled={connectionState === 'disconnected' && resources.length === 0} onRetry={() => loadDashboard(true)} onViewAll={() => { setStatusFilter('expiring-soon'); setSearch(''); setEnvironmentFilter('all'); document.getElementById('resources')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} />

          <section className="insights-grid" id="costs">
            <article className="panel">
              <div className="panel-heading"><div><h2>Resource distribution</h2><p>Resources by environment</p></div><span className="panel-icon"><Icon name="grid" /></span></div>
              {loading ? <div className="chart-loading"><span className="spinner" />Loading distribution…</div> : connectionState === 'disconnected' && resources.length === 0 ? <div className="chart-empty">Distribution unavailable — API disconnected</div> : <DistributionChart resources={resources} />}
            </article>
            <article className="panel">
              <div className="panel-heading"><div><h2>Cost by owner</h2><p>Monthly spend breakdown</p></div><span className="panel-icon"><Icon name="chart" /></span></div>
              {loading ? <div className="chart-loading"><span className="spinner" />Loading cost analysis…</div> : connectionState === 'disconnected' && ownerCosts.length === 0 ? <div className="chart-empty">Cost analysis unavailable — API disconnected</div> : <CostChart costs={ownerCosts} />}
            </article>
          </section>

          <section className="panel owner-panel">
            <div className="panel-heading"><div><h2>Owner cost breakdown</h2><p>Compare active and expired resource spend</p></div><span className="panel-heading-actions"><button className="button button-outline export-button" disabled={connectionState === 'disconnected' && ownerCosts.length === 0} onClick={() => downloadCsv(`cloudsweep-owner-costs-${csvDateStamp()}.csv`, ['Owner', 'Active Cost (USD)', 'Expired Cost (USD)', 'Total Cost (USD)'], ownerCosts.map(item => [item.owner || 'Unassigned', Number(item.active) || 0, Number(item.expired) || 0, Number(item.total) || 0]))}><Icon name="download" size={14} /> Export CSV</button><span className="table-count">{ownerCosts.length} owners</span></span></div>
            {loading ? <div className="chart-loading"><span className="spinner" />Loading owner costs…</div> : connectionState === 'disconnected' && ownerCosts.length === 0 ? <div className="compact-empty">Owner cost data unavailable — API disconnected.</div> : ownerCosts.length === 0 ? <div className="compact-empty">No owner cost data to display yet.</div> : (
              <div className="owner-table-wrap"><table className="owner-table"><thead><tr><th>OWNER</th><th>ACTIVE COST</th><th>EXPIRED COST</th><th>TOTAL COST</th></tr></thead><tbody>
                {ownerCosts.map((item, index) => <tr key={item.owner || index}><td><span className="owner-avatar">{(item.owner || '?').slice(0, 1).toUpperCase()}</span><strong>{item.owner || 'Unassigned'}</strong></td><td>{formatCost(item.active)}</td><td className={Number(item.expired) > 0 ? 'expired-value' : ''}>{formatCost(item.expired)}</td><td className="total-value">{formatCost(item.total)}</td></tr>)}
              </tbody></table></div>
            )}
          </section>

          <section className="panel resources-panel" id="resources">
            <div className="resource-heading"><div><h2>Cloud resources</h2><p>Manage and monitor your deployed infrastructure</p></div><span className="panel-heading-actions"><button className="button button-outline export-button" disabled={resources.length === 0 || (connectionState === 'disconnected' && resources.length === 0)} onClick={() => exportResourcesCsv(resources, `cloudsweep-resources-${csvDateStamp()}.csv`)}><Icon name="download" size={14} /> Export all</button><button className="button button-outline export-button" disabled={filteredResources.length === 0} onClick={() => exportResourcesCsv(filteredResources, `cloudsweep-filtered-resources-${csvDateStamp()}.csv`)}><Icon name="download" size={14} /> Export filtered</button><button className="button button-outline refresh-button" onClick={() => loadDashboard(true)} disabled={refreshing} aria-label="Refresh resources"><Icon name="refresh" size={16} />{refreshing ? 'Refreshing…' : 'Refresh'}</button></span></div>
            <div className="toolbar">
              <label className="search-box"><Icon name="search" size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search resources or owners…" aria-label="Search resources or owners" />{search && <button className="clear-search" onClick={() => setSearch('')} aria-label="Clear search"><Icon name="close" size={15} /></button>}</label>
              <label className="filter-select"><span>Environment</span><select value={environmentFilter} onChange={event => setEnvironmentFilter(event.target.value)}><option value="all">All environments</option>{ENVIRONMENTS.map(environment => <option key={environment} value={environment}>{environment}</option>)}</select></label>
              <label className="filter-select"><span>Status</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="expiring-soon">Expiring soon</option><option value="expired">Expired</option></select></label>
            </div>
            {loading ? <div className="table-loading"><span className="spinner" />Loading your resources…</div> : error && resources.length === 0 ? (
              <div className="empty-state filtered-empty"><h3>Resources are unavailable</h3><p>We couldn’t load your resource data. Check the API connection and try again.</p><button className="text-button" onClick={() => loadDashboard(true)}>Retry loading</button></div>
            ) : resources.length === 0 ? (
              <div className="empty-state"><div className="empty-icon"><Icon name="cloud" size={25} /></div><h3>No resources yet</h3><p>Add your first cloud resource to start tracking costs and expiry dates.</p><button className="button button-primary" onClick={openCreate}><Icon name="plus" size={16} /> Add your first resource</button></div>
            ) : filteredResources.length === 0 ? (
              <div className="empty-state filtered-empty"><h3>No matching resources</h3><p>Try changing your search or filters.</p><button className="text-button" onClick={() => { setSearch(''); setEnvironmentFilter('all'); setStatusFilter('all') }}>Clear filters</button></div>
            ) : (
              <div className="resource-table-wrap"><table className="resource-table"><thead><tr><th>RESOURCE</th><th>OWNER</th><th>ENVIRONMENT</th><th>MONTHLY COST</th><th>EXPIRY DATE</th><th>STATUS</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
                {filteredResources.map((resource, index) => {
                  const id = resource._id || resource.id || `${resource.name}-${index}`
                  return <tr key={id}>
                    <td><span className="resource-avatar">{(resource.name || '?').slice(0, 1).toUpperCase()}</span><strong>{resource.name || 'Unnamed resource'}</strong></td>
                    <td className="muted-cell">{resource.owner || '—'}</td>
                    <td><span className={`environment-tag env-${resource.environment}`}>{resource.environment || '—'}</span></td>
                    <td className="cost-cell">{formatCost(resource.cost)}</td>
                    <td className="muted-cell"><span className="expiry-date-cell">{formatDate(resource.expiryDate)}<small>{formatDaysRemaining(resource)}</small></span></td>
                    <td><StatusBadge resource={resource} /></td>
                    <td><div className="row-actions"><button className="icon-button action-button" onClick={() => { setModalResource(resource); setShowResourceModal(true) }} aria-label={`Edit ${resource.name}`}><Icon name="edit" size={16} /></button><button className="icon-button action-button delete-action" onClick={() => setDeleteResource(resource)} aria-label={`Delete ${resource.name}`}><Icon name="trash" size={16} /></button></div></td>
                  </tr>
                })}
              </tbody></table></div>
            )}
            {!loading && resources.length > 0 && <div className="table-footer"><span>Showing <b>{filteredResources.length}</b> of <b>{resources.length}</b> resources</span><span>{connectionState === 'disconnected' ? 'Showing last loaded data — API disconnected' : 'Data synced with CloudSweep API'}</span></div>}
          </section>

          <RecommendationsPanel data={recommendationsData} loading={loading} hasError={connectionState === 'disconnected'} hasData={recommendationsData !== null || resources.length > 0} onRetry={() => loadDashboard(true)} />

          <BudgetPanel budget={budget} loading={loading} hasError={connectionState === 'disconnected'} hasData={budget !== null || resources.length > 0} savingBudget={savingBudget} onSaveBudget={saveBudget} onRetry={() => loadDashboard(true)} />

          <ActivityPanel
            activities={activities}
            page={activityPage}
            limit={activityLimit}
            total={activityTotal}
            totalPages={activityTotalPages}
            loading={activityLoading}
            hasError={activityError}
            filter={activityFilter}
            nameSearch={activityNameSearch}
            onFilterChange={value => { setActivityFilter(value); setActivityPage(1); loadActivities(1, value, activityStateRef.current.name) }}
            onNameSearchChange={value => { setActivityNameSearch(value); setActivityPage(1); loadActivities(1, activityStateRef.current.filter, value) }}
            onPageChange={nextPage => { setActivityPage(nextPage); loadActivities(nextPage, activityStateRef.current.filter, activityStateRef.current.name) }}
            onRetry={() => loadActivities(activityStateRef.current.page, activityStateRef.current.filter, activityStateRef.current.name)}
          />

          <footer className="page-footer"><span>CloudSweep <span>·</span> Cloud resource management</span><span>Built for a more efficient cloud.</span></footer>
        </div>
      </main>

      {showResourceModal && <ResourceModal resource={modalResource === 'new' ? null : modalResource} onClose={() => { setShowResourceModal(false); setModalResource(null) }} onSave={saveResource} saving={saving} />}
      {deleteResource && <DeleteModal resource={deleteResource} onClose={() => setDeleteResource(null)} onConfirm={confirmDelete} deleting={deleting} />}
    </div>
  )
}

export default App
