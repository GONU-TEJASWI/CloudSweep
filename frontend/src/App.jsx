import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'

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
    : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}

function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
    chart: <><path d="M3 3v18h18" /><path d="m7 14 4-4 4 3 6-7" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    cloud: <><path d="M7.5 18a4.5 4.5 0 1 1 .8-8.9A6 6 0 0 1 20 11a3.5 3.5 0 0 1-.5 7H7.5Z" /></>,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m4 4v7m6-7v7" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3" /></>,
  }
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

function MetricCard({ label, value, note, icon, tone, loading }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}><Icon name={icon} size={19} /></div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{loading ? <span className="skeleton skeleton-number" /> : value}</div>
      <div className="metric-note">{note}</div>
    </article>
  )
}

function StatusBadge({ expired }) {
  return <span className={`status-badge ${expired ? 'status-expired' : 'status-active'}`}><span />{expired ? 'Expired' : 'Active'}</span>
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
    if (!form.name.trim() || !form.owner.trim() || form.cost === '' || !form.expiryDate) {
      setFormError('Please complete every field before saving.')
      return
    }
    const cost = Number(form.cost)
    if (!Number.isFinite(cost) || cost < 0) {
      setFormError('Cost must be a valid non-negative number.')
      return
    }
    await onSave({ ...form, name: form.name.trim(), owner: form.owner.trim(), cost })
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
            <label>Expiry date<input type="date" value={form.expiryDate} onChange={event => update('expiryDate', event.target.value)} /></label>
          </div>
          {formError && <p className="inline-error">{formError}</p>}
          <div className="modal-actions"><button type="button" className="button button-muted" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Saving…' : resource ? 'Save changes' : 'Add resource'}</button></div>
        </form>
      </section>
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
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [environmentFilter, setEnvironmentFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modalResource, setModalResource] = useState(null)
  const [showResourceModal, setShowResourceModal] = useState(false)
  const [deleteResource, setDeleteResource] = useState(null)

  const loadDashboard = useCallback(async (background = false) => {
    if (background) setRefreshing(true)
    else setLoading(true)
    setError('')
    try {
      const [resourceData, expiredData, costData] = await Promise.all([
        request('/resources'),
        request('/expired-resources'),
        request('/costs/grouped-by-owner'),
      ])
      setResources(getArray(resourceData, 'resources'))
      setExpiredResources(getArray(expiredData, 'expired resources'))
      setOwnerCosts(getArray(costData, 'grouped costs'))
    } catch (loadError) {
      setError(loadError.message || 'Unable to load dashboard data.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => loadDashboard(), 0)
    return () => window.clearTimeout(timer)
  }, [loadDashboard])
  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const activeResources = resources.filter(resource => !resource.isExpired)
  const totalCost = resources.reduce((sum, resource) => sum + (Number(resource.cost) || 0), 0)
  const expiredCost = expiredResources.reduce((sum, resource) => sum + (Number(resource.cost) || 0), 0)
  const filteredResources = useMemo(() => resources.filter(resource => {
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || `${resource.name || ''} ${resource.owner || ''}`.toLowerCase().includes(query)
    const matchesEnvironment = environmentFilter === 'all' || resource.environment === environmentFilter
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'expired' ? resource.isExpired : !resource.isExpired)
    return matchesSearch && matchesEnvironment && matchesStatus
  }), [resources, search, environmentFilter, statusFilter])

  async function saveResource(payload) {
    setSaving(true)
    setError('')
    try {
      const editing = modalResource && modalResource !== 'new'
      const id = modalResource?._id || modalResource?.id
      await request(editing ? `/resources/${encodeURIComponent(id)}` : '/resources', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      })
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
      await request(`/resources/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        ...(production ? { headers: { 'X-Confirm-Delete': 'true' } } : {}),
      })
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

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="CloudSweep home"><span className="brand-mark"><Icon name="cloud" size={22} /></span><span>cloud<span className="brand-light">sweep</span></span></a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item selected" href="#overview"><Icon name="grid" />Overview</a>
          <a className="nav-item" href="#resources"><Icon name="layers" />Resources<span className="nav-count">{resources.length}</span></a>
          <a className="nav-item" href="#costs"><Icon name="chart" />Cost insights</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-status"><span className="online-dot" /><span><b>All systems operational</b><small>CloudSweep API connected</small></span></div>
          <div className="profile"><div className="avatar">CS</div><div><b>CloudSweep</b><small>Workspace admin</small></div><span className="profile-menu">•••</span></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <b>Overview</b></div>
          <div className="topbar-actions"><span className="live-indicator"><i /> Live data</span><button className="icon-button notification-button" aria-label="Notifications"><Icon name="bell" /></button><div className="avatar avatar-small">CS</div></div>
        </header>

        <div className="page-content" id="overview">
          <section className="welcome-row">
            <div><span className="eyebrow">CLOUD RESOURCE MANAGEMENT</span><h1>Your cloud, in control.</h1><p>Monitor resource health and keep your cloud spend in check.</p></div>
            <button className="button button-primary add-button" onClick={openCreate}><Icon name="plus" size={17} /> Add resource</button>
          </section>

          {error && <div className="alert alert-error" role="alert"><span>{error}</span><button onClick={() => loadDashboard(true)} className="text-button">Try again</button><button className="alert-close" onClick={() => setError('')} aria-label="Dismiss error"><Icon name="close" size={16} /></button></div>}
          {notice && <div className="alert alert-success" role="status"><span className="success-check">✓</span>{notice}<button className="alert-close" onClick={() => setNotice('')} aria-label="Dismiss notification"><Icon name="close" size={16} /></button></div>}

          <section className="metric-grid" aria-label="Resource summary">
            <MetricCard label="Total resources" value={resources.length} note="Across all environments" icon="layers" tone="violet" loading={loading} />
            <MetricCard label="Active resources" value={activeResources.length} note="Currently running" icon="cloud" tone="green" loading={loading} />
            <MetricCard label="Expired resources" value={expiredResources.length} note="Review for cleanup" icon="bell" tone="orange" loading={loading} />
            <MetricCard label="Total monthly cost" value={formatCost(totalCost)} note="Across all resources" icon="chart" tone="blue" loading={loading} />
            <MetricCard label="Expired resource cost" value={formatCost(expiredCost)} note="Potential savings" icon="arrow" tone="red" loading={loading} />
          </section>

          <section className="insights-grid" id="costs">
            <article className="panel">
              <div className="panel-heading"><div><h2>Resource distribution</h2><p>Resources by environment</p></div><span className="panel-icon"><Icon name="grid" /></span></div>
              {loading ? <div className="chart-loading"><span className="spinner" />Loading distribution…</div> : <DistributionChart resources={resources} />}
            </article>
            <article className="panel">
              <div className="panel-heading"><div><h2>Cost by owner</h2><p>Monthly spend breakdown</p></div><span className="panel-icon"><Icon name="chart" /></span></div>
              {loading ? <div className="chart-loading"><span className="spinner" />Loading cost analysis…</div> : <CostChart costs={ownerCosts} />}
            </article>
          </section>

          <section className="panel owner-panel">
            <div className="panel-heading"><div><h2>Owner cost breakdown</h2><p>Compare active and expired resource spend</p></div><span className="table-count">{ownerCosts.length} owners</span></div>
            {loading ? <div className="chart-loading"><span className="spinner" />Loading owner costs…</div> : ownerCosts.length === 0 ? <div className="compact-empty">No owner cost data to display yet.</div> : (
              <div className="owner-table-wrap"><table className="owner-table"><thead><tr><th>OWNER</th><th>ACTIVE COST</th><th>EXPIRED COST</th><th>TOTAL COST</th></tr></thead><tbody>
                {ownerCosts.map((item, index) => <tr key={item.owner || index}><td><span className="owner-avatar">{(item.owner || '?').slice(0, 1).toUpperCase()}</span><strong>{item.owner || 'Unassigned'}</strong></td><td>{formatCost(item.active)}</td><td className={Number(item.expired) > 0 ? 'expired-value' : ''}>{formatCost(item.expired)}</td><td className="total-value">{formatCost(item.total)}</td></tr>)}
              </tbody></table></div>
            )}
          </section>

          <section className="panel resources-panel" id="resources">
            <div className="resource-heading"><div><h2>Cloud resources</h2><p>Manage and monitor your deployed infrastructure</p></div><button className="button button-outline refresh-button" onClick={() => loadDashboard(true)} disabled={refreshing} aria-label="Refresh resources"><Icon name="refresh" size={16} />{refreshing ? 'Refreshing…' : 'Refresh'}</button></div>
            <div className="toolbar">
              <label className="search-box"><Icon name="search" size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search resources or owners…" aria-label="Search resources or owners" />{search && <button className="clear-search" onClick={() => setSearch('')} aria-label="Clear search"><Icon name="close" size={15} /></button>}</label>
              <label className="filter-select"><span>Environment</span><select value={environmentFilter} onChange={event => setEnvironmentFilter(event.target.value)}><option value="all">All environments</option>{ENVIRONMENTS.map(environment => <option key={environment} value={environment}>{environment}</option>)}</select></label>
              <label className="filter-select"><span>Status</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="expired">Expired</option></select></label>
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
                    <td className="muted-cell">{formatDate(resource.expiryDate)}</td>
                    <td><StatusBadge expired={Boolean(resource.isExpired)} /></td>
                    <td><div className="row-actions"><button className="icon-button action-button" onClick={() => { setModalResource(resource); setShowResourceModal(true) }} aria-label={`Edit ${resource.name}`}><Icon name="edit" size={16} /></button><button className="icon-button action-button delete-action" onClick={() => setDeleteResource(resource)} aria-label={`Delete ${resource.name}`}><Icon name="trash" size={16} /></button></div></td>
                  </tr>
                })}
              </tbody></table></div>
            )}
            {!loading && resources.length > 0 && <div className="table-footer"><span>Showing <b>{filteredResources.length}</b> of <b>{resources.length}</b> resources</span><span>Data synced with CloudSweep API</span></div>}
          </section>

          <footer className="page-footer"><span>CloudSweep <span>·</span> Cloud resource management</span><span>Built for a more efficient cloud.</span></footer>
        </div>
      </main>

      {showResourceModal && <ResourceModal resource={modalResource === 'new' ? null : modalResource} onClose={() => { setShowResourceModal(false); setModalResource(null) }} onSave={saveResource} saving={saving} />}
      {deleteResource && <DeleteModal resource={deleteResource} onClose={() => setDeleteResource(null)} onConfirm={confirmDelete} deleting={deleting} />}
    </div>
  )
}

export default App
