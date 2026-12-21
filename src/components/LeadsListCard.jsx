import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { usePersistedFilterState } from '../hooks/usePersistedFilterState'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { BDM_NONE, fetchLastActivityPerLead, LEADS_PAGE_SIZE, OFFICE_UNSET, SITE_STAGE_UNSET } from '../lib/dashboardQueries'
import { fetchActiveBdms } from '../lib/bdmQueries'
import { fetchLeadsListPage } from '../lib/screenQueries'
import { fetchProducts } from '../lib/lookupQueries'
import { leadProductIds, productsById, productsOf } from '../lib/productShares'
import { stageChipClass } from '../lib/statusColors'
import { STALE_DAYS, staleGateDays } from '../lib/attention'
import { LEAD_STAGE_OPTIONS, stageLabel } from '../lib/leadStageOptions'
import { SITE_STAGE_OPTIONS } from '../lib/siteStageOptions'
import { SOURCE_TYPE_OPTIONS, SOURCE_TYPE_LABELS } from '../lib/sourceTypeOptions'
import { TERRITORY_OPTIONS, territoryLabel } from '../lib/territoryOptions'
import { formatCurrencyCompact } from '../lib/format'
import NumPadInput from './NumPadInput'
import { dealValueOrNull } from '../lib/pipelineValue'
import EmployeeLink from './EmployeeLink'
import BdmChip from './BdmChip'
import { isWonImportLead } from '../lib/wonImport'
import { isPoolLead } from '../lib/poolLeads'
import { errorMessage } from '../lib/errorMessage'
import { leadDisplayName, leadSiteLabel } from '../lib/leadName'
import { MIN_QUERY_LENGTH } from '../lib/searchQueries'
import { canFilterLeadsByBdm, ROLES } from '../lib/roles'
import { useCanExportLeads } from '../hooks/useCanExportLeads'
import { useAuth } from '../contexts/AuthContext'
import LeadExportPanel from './LeadExportPanel'
import MultiSelectFilter from './MultiSelectFilter'
import { LaIcon } from './LogActivityIcons'
import { CONFIG } from '../lib/businessConfig'
import { useLeadLabels } from '../hooks/useLeadLabels'

// "touched today" / "Nd ago", turning "Nd silent" + red past STALE_DAYS —
// same threshold attention.js already uses elsewhere, not a second
// definition of staleness.
//
// Real bug fixed here: a lead with no logged activity AND a null
// created_at (confirmed live on lead #402/"VINAY") used to fall through to
// new Date(null) — epoch, 1970 — rendering as "20687d silent". lastAt can
// genuinely be null now that both sources of it can be missing, so it's
// checked before doing date math instead of assumed present the way
// attention.js's daysSince already treats the same fallback chain.
function recencyInfo(lead, lastActivityByLead) {
  const lastAt = lastActivityByLead.get(lead.id) ?? lead.created_at
  if (!lastAt) return { label: 'no activity on record', isStale: false }
  const days = Math.floor((Date.now() - new Date(lastAt).getTime()) / 86400000)
  // Gate on the floored age, label with the real one — see HISTORY_STARTS_AT
  // in attention.js. Without this a legacy lead reads a red "847d silent"
  // here while Needs Attention correctly reports nothing to do.
  const gate = staleGateDays(lastActivityByLead.get(lead.id) ?? null, lead.created_at, lead)
  const isStale = gate != null && gate >= STALE_DAYS
  return { label: isStale ? `${days}d silent` : days <= 0 ? 'touched today' : `${days}d ago`, isStale }
}

// Debounce the two free-typed value inputs and the search box — a
// select/chip/segmented click should refetch instantly, same split
// PartySearchOrCreate already draws between debounced text search and
// immediate controls. Search now hits the database (resolveLeadsSearchFilter
// below), so it needs the same debounce discipline the value inputs already
// have — same 350ms searchQueries.js/PartySearchOrCreate use elsewhere.
const VALUE_DEBOUNCE_MS = 400
const SEARCH_DEBOUNCE_MS = 350

// Both of these are src/lib/leadName.js now, one rule for the whole app. The
// Site column deliberately shows whatever the name DIDN'T take (leadSiteLabel),
// so a lead named after its address doesn't print that address twice in one row
// — which is what the old nickname-first pair did the moment address outranked
// nickname.
function partyLabel(lead) {
  return leadDisplayName(lead)
}

function siteLabel(lead) {
  return leadSiteLabel(lead) ?? '—'
}

function formatValueChip(min, max) {
  const hasMin = min !== '' && min != null
  const hasMax = max !== '' && max != null
  if (hasMin && hasMax) return `${formatCurrencyCompact(Number(min))}–${formatCurrencyCompact(Number(max))}`
  if (hasMin) return `${formatCurrencyCompact(Number(min))}+`
  if (hasMax) return `Up to ${formatCurrencyCompact(Number(max))}`
  return null
}

// showOwnerFilter: does this viewer oversee more than one person? True for an
// owner and for a sales coordinator (whose `employees` is pre-narrowed to
// their own team by Dashboard). It was named `isOwner`, which read as a role
// check and so silently denied a coordinator the owner facet.
// `title` is passed in rather than derived here, so this card and AppNav's
// header can't end up calling the same list two different things.
// A single lead's value for DISPLAY. dealValueOrNull returns null when the lead
// carries neither a quote nor an order value, and an unpriced deal must read
// '—' rather than ₹0 — see pipelineValue.js.
function formatLeadValue(lead) {
  const v = dealValueOrNull(lead)
  return v == null ? '—' : formatCurrencyCompact(v)
}

// Persisted across a "click into a lead, then Back" round trip, reset on a
// fresh nav-link visit — see usePersistedFilterState's own header comment.
const FILTERS_STORAGE_KEY = 'vip-filters:leads-list'

// The four multi-select facets are lists. A list saved in sessionStorage before
// they were (a bare string, or '') still reads correctly.
function asList(value) {
  if (Array.isArray(value)) return value
  return value ? [value] : []
}

// "Calling, RFQ Raised" for up to two picks, "3 selected" past that — the
// words every summary of a multi-select uses (chips, the export's About sheet).
function listWords(labels) {
  return labels.length <= 2 ? labels.join(', ') : `${labels.length} selected`
}

const STAGE_FILTER_OPTIONS = LEAD_STAGE_OPTIONS.map((stage) => ({ value: stage, label: stageLabel(stage) }))
const SITE_STAGE_FILTER_OPTIONS = [
  ...SITE_STAGE_OPTIONS.map((s) => ({ value: s, label: s })),
  { value: SITE_STAGE_UNSET, label: 'Not set' },
]
const SOURCE_FILTER_OPTIONS = SOURCE_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))
// The five offices, plus "Not set" for a lead nobody has given an office.
const OFFICE_FILTER_OPTIONS = [
  ...TERRITORY_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
  { value: OFFICE_UNSET, label: 'Not set' },
]
const officeWord = (o) => (o === OFFICE_UNSET ? 'Not set' : territoryLabel(o))

// "No leads yet", shared so it keeps one identity across renders. Never mutated.
const NO_LEADS = []
// "No BDM filter", shared for the same reason — a fresh [] each render would
// change filtersKey's inputs and listParams' memo on every pass.
const NO_BDM_FILTER = []
// "No later pages fetched yet" for the scroll-loaded part of the list.
const EMPTY_MORE = { key: null, leads: [], nextPage: 1, loading: false, error: null, done: false }

// includePoolLeads: only a BDM's My Leads passes true — a lead they sent to
// the owner is still theirs to see, while for everyone else a lead waiting in
// the pool is not on this list until it is assigned (src/lib/poolLeads.js).
function LeadsListCard({ showOwnerFilter, employees, title, ownerScopeIds, managerScope, onManagerScopeChange, includePoolLeads = false }) {
  const [employeeFilterRaw, setEmployeeFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'employeeFilter', [])
  const [stageFilterRaw, setStageFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'stageFilter', [])
  const [siteStageFilterRaw, setSiteStageFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'siteStageFilter', [])
  const [sourceFilterRaw, setSourceFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'sourceFilter', [])
  const [productFilterRaw, setProductFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'productFilter', [])
  const [officeFilterRaw, setOfficeFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'officeFilter', [])
  const [bdmFilterRaw, setBdmFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'bdmFilter', [])
  const [statusFilter, setStatusFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'statusFilter', '')
  const [minValueInput, setMinValueInput] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'minValueInput', '')
  const [maxValueInput, setMaxValueInput] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'maxValueInput', '')
  const [minValue, setMinValue] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'minValue', '')
  const [maxValue, setMaxValue] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'maxValue', '')
  const [search, setSearch] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'search', '')
  const employeeFilter = useMemo(() => asList(employeeFilterRaw), [employeeFilterRaw])
  const stageFilter = useMemo(() => asList(stageFilterRaw), [stageFilterRaw])
  const siteStageFilter = useMemo(() => asList(siteStageFilterRaw), [siteStageFilterRaw])
  const sourceFilter = useMemo(() => asList(sourceFilterRaw), [sourceFilterRaw])
  const productFilter = useMemo(() => asList(productFilterRaw), [productFilterRaw])
  const officeFilter = useMemo(() => asList(officeFilterRaw), [officeFilterRaw])

  // The BDM facet. `canFilterBdm` is the ONE flag for it (roles.js): the field
  // below and every use of the saved pick read it, so a role without the
  // control can never be filtered by a pick it has no way to see or clear — the
  // saved filters live in sessionStorage, which a second sign-in in the same
  // tab inherits. The roster is the same remembered query Architect Network
  // and the Follow-ups page read, so it paints at once.
  const { employee } = useAuth()
  const canFilterBdm = canFilterLeadsByBdm(employee?.role)
  const bdmFilterSaved = useMemo(() => asList(bdmFilterRaw), [bdmFilterRaw])
  const bdmFilter = canFilterBdm ? bdmFilterSaved : NO_BDM_FILTER
  const bdmRosterQuery = useCachedQuery(['bdm', 'active-bdms'], fetchActiveBdms, { enabled: canFilterBdm })
  const bdmRoster = bdmRosterQuery.result?.data
  // Each active BDM by name, then "No BDM" last (as "Not set" sits last in the
  // Office and Site stage lists).
  const bdmOptions = useMemo(
    () => [...(bdmRoster ?? NO_LEADS).map((b) => ({ value: String(b.id), label: b.name })), { value: BDM_NONE, label: 'No BDM' }],
    [bdmRoster]
  )
  // The picks in words. An id the roster no longer knows (a BDM deactivated
  // since it was saved) simply has no name here.
  const bdmNames = useMemo(
    () => bdmFilter.map((id) => bdmOptions.find((o) => o.value === id)?.label).filter(Boolean),
    [bdmFilter, bdmOptions]
  )

  // The product facet and the Product column both read the shared products
  // lookup (one remembered request for the whole app). A lead's product_ids
  // are ids; a name that can't be resolved simply isn't shown.
  const productsQuery = useCachedQuery(['lookup', 'products'], fetchProducts)
  const productList = productsQuery.result && !productsQuery.result.error ? productsQuery.result.data : NO_LEADS
  const productMap = useMemo(() => productsById(productList), [productList])
  const productOptions = useMemo(() => productList.map((p) => ({ value: String(p.id), label: p.name })), [productList])
  const pickedProductNames = useMemo(
    () => productFilter.map((id) => productOptions.find((o) => o.value === id)?.label).filter(Boolean),
    [productFilter, productOptions]
  )

  // Not persisted — derived from `search` (which is) via the debounce effect
  // below. Seeded from search's own restored value so a POP-navigation
  // round trip doesn't wait out a debounce delay before showing the right
  // page again.
  const [debouncedSearch, setDebouncedSearch] = useState(search)


  // Only the value inputs are debounced — everything else here is a
  // click/select, not free typing, so it can refetch immediately.
  useEffect(() => {
    const timeout = setTimeout(() => {
      setMinValue(minValueInput)
      setMaxValue(maxValueInput)
    }, VALUE_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
    // setMinValue/setMaxValue come from usePersistedFilterState, which wraps
    // useState — stable across renders same as any useState setter, so
    // listing them is just satisfying the linter, not a behavior change.
  }, [minValueInput, maxValueInput, setMinValue, setMaxValue])

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
  }, [search])

  // ownerScopeIds (a sales manager's My-leads/Team-leads toggle, see
  // Dashboard.jsx) restricts the query to a SET of owners rather than the
  // single one `employeeFilter`'s dropdown picks — RLS alone can't express
  // "just my own" vs "just my team's" for a manager, since both are
  // legitimately visible to them. A scope of exactly one id (My leads) always
  // wins over whatever `employeeFilter` happens to hold — there's nothing
  // else it could mean. A wider scope (Team leads) only applies when no
  // specific team member is picked; picking one narrows further, the same
  // way an owner's or coordinator's employeeFilter always has.
  const singleOwnerScope = ownerScopeIds && ownerScopeIds.length === 1
  const scopedOwnerId = singleOwnerScope ? String(ownerScopeIds[0]) : null
  const effectiveEmployeeId = useMemo(
    () => (scopedOwnerId ? [scopedOwnerId] : employeeFilter.length ? employeeFilter : null),
    [scopedOwnerId, employeeFilter]
  )
  const effectiveEmployeeIds = !singleOwnerScope && ownerScopeIds && !employeeFilter.length ? ownerScopeIds : null

  // The filter combination the list on screen belongs to. The first page is
  // fetched (and remembered) under it; the pages that follow as you scroll are
  // kept against it, so changing any filter or the search starts the list over.
  const filtersKey = JSON.stringify([
    effectiveEmployeeId,
    effectiveEmployeeIds,
    stageFilter,
    siteStageFilter,
    productFilter,
    sourceFilter,
    officeFilter,
    bdmFilter,
    statusFilter,
    minValue,
    maxValue,
    debouncedSearch,
    includePoolLeads,
  ])

  const listParams = useMemo(
    () => ({
      employeeId: effectiveEmployeeId,
      employeeIds: effectiveEmployeeIds,
      stage: stageFilter,
      siteStage: siteStageFilter,
      product: productFilter,
      source: sourceFilter,
      office: officeFilter,
      bdm: bdmFilter,
      status: statusFilter || null,
      minValue: minValue !== '' ? Number(minValue) : null,
      maxValue: maxValue !== '' ? Number(maxValue) : null,
      search: debouncedSearch,
      includePool: includePoolLeads,
      page: 0,
    }),
    [effectiveEmployeeId, effectiveEmployeeIds, stageFilter, siteStageFilter, productFilter, sourceFilter, officeFilter, bdmFilter, statusFilter, minValue, maxValue, debouncedSearch, includePoolLeads]
  )
  // Remembered on the device (instant open): reopening All Leads with the same
  // filters paints the first page at once and refreshes it. A typed search is
  // not stored — every distinct term would become its own saved copy.
  const listQuery = useCachedQuery(['leads-list', filtersKey, 0], () => fetchLeadsListPage(listParams), {
    persist: debouncedSearch.trim() === '',
  })
  const listResult = listQuery.result
  const loading = listResult === undefined
  const error = listResult?.error ? errorMessage(listResult.error) : null
  const firstLeads = listResult?.data?.leads ?? NO_LEADS
  const totalCount = listResult?.data?.count ?? 0
  // True when the search term matched more parties/sites/employees than
  // resolveLeadsSearchFilter's per-table cap (50) — the results are then only
  // a subset of everything that matches, and saying so beats letting a
  // partial list look like the complete answer.
  const searchCapped = listResult?.data?.searchCapped ?? false

  // No pages: the list keeps loading as you scroll. The first page is the
  // remembered query above; every later page is fetched here and appended,
  // against the filters it was asked under (`key`) — a filter change in the
  // middle of a fetch drops the answer instead of mixing two lists.
  const [more, setMore] = useState(EMPTY_MORE)
  const moreHere = more.key === filtersKey ? more : EMPTY_MORE
  const filtersKeyRef = useRef(filtersKey)
  filtersKeyRef.current = filtersKey
  const paramsRef = useRef(listParams)
  paramsRef.current = listParams
  const moreBusyRef = useRef(false)
  const nextPage = moreHere.nextPage
  const loadMore = useCallback(async () => {
    if (moreBusyRef.current) return
    moreBusyRef.current = true
    const key = filtersKeyRef.current
    setMore((prev) => ({ ...(prev.key === key ? prev : { ...EMPTY_MORE, key }), loading: true, error: null }))
    const res = await fetchLeadsListPage({ ...paramsRef.current, page: nextPage })
    moreBusyRef.current = false
    setMore((prev) => {
      if (prev.key !== key || filtersKeyRef.current !== key) return prev
      if (res.error) return { ...prev, loading: false, error: errorMessage(res.error) }
      const got = res.data.leads
      const seen = new Set(prev.leads.map((l) => l.id))
      return {
        ...prev,
        leads: [...prev.leads, ...got.filter((l) => !seen.has(l.id))],
        nextPage: prev.nextPage + 1,
        loading: false,
        done: got.length < LEADS_PAGE_SIZE,
      }
    })
  }, [nextPage])
  const leads = useMemo(() => {
    if (!moreHere.leads.length) return firstLeads
    const seen = new Set(firstLeads.map((l) => l.id))
    return [...firstLeads, ...moreHere.leads.filter((l) => !seen.has(l.id))]
  }, [firstLeads, moreHere.leads])
  const hasMore = !loading && !error && !moreHere.done && leads.length < totalCount
  // A client with more than one lead gets a short label on each phone row
  // (leadLabel.js). The desktop table has Site and Product columns of its own
  // that already tell them apart, so it draws none.
  const leadLabels = useLeadLabels(leads.map((l) => l.party_id))


  // "Download Excel" — the owner, plus anyone the owner has switched it on for
  // (roles.js's canExportLeads, read through useCanExportLeads), at both
  // widths. It exports with `listParams` itself, the object this page was
  // fetched with, so the file holds exactly the leads the count line promises —
  // for a manager that means "Mine" or "Team", whichever the switch is on.
  const canExport = useCanExportLeads()
  const isOwnerViewer = employee?.role === ROLES.OWNER
  const [exportOpen, setExportOpen] = useState(false)
  // "Downloaded N leads", shown until the filters change.
  const [exportDone, setExportDone] = useState(null)

  // The filters as the file describes them — the APPLIED values (debounced
  // quote range and search), in the words the screen uses. `active` ones name
  // the file.
  const exportFilterSummary = useMemo(() => {
    const summary = []
    // A manager's Mine / Team switch decides whose leads the file holds, and
    // nothing else on the screen says so — name it, or a downloaded file can't
    // tell you which of the two it is.
    if (onManagerScopeChange) {
      summary.push(
        managerScope === 'team'
          ? { label: 'Whose leads', value: 'My team', active: true, fileLabel: 'My team' }
          : { label: 'Whose leads', value: `Mine (${employee?.name ?? 'own leads'})`, active: true, fileLabel: 'My leads' }
      )
    }
    const status = { active: 'Active (not won or lost)', inactive: 'Closed (won or lost)' }[statusFilter]
    summary.push({ label: 'Status', value: status ?? 'All', active: !!status, fileLabel: statusFilter === 'active' ? 'Active' : 'Closed' })
    if (showOwnerFilter) {
      const names = employeeFilter.map((id) => employees.find((e) => String(e.id) === id)?.name).filter(Boolean)
      // "All owners" is only true for the owner; anyone else's list is already
      // narrowed to their own team.
      summary.push({
        label: 'Owner',
        value: names.length ? names.join(', ') : isOwnerViewer ? 'All owners' : 'Whole team',
        active: names.length > 0,
        fileLabel: listWords(names),
      })
    }
    const stages = stageFilter.map(stageLabel)
    summary.push({ label: 'Lead stage', value: stages.length ? stages.join(', ') : 'All stages', active: stages.length > 0, fileLabel: listWords(stages) })
    const siteStages = siteStageFilter.map((s) => (s === SITE_STAGE_UNSET ? 'Not set' : s))
    summary.push({
      label: 'Site stage',
      value: siteStages.length ? siteStages.join(', ') : 'All site stages',
      active: siteStages.length > 0,
      fileLabel: `Site stage ${listWords(siteStages)}`,
    })
    summary.push({
      label: 'Product',
      value: pickedProductNames.length ? pickedProductNames.join(', ') : productFilter.length ? 'Selected' : 'All products',
      active: productFilter.length > 0,
      fileLabel: `Product ${listWords(pickedProductNames)}`,
    })
    const sources = sourceFilter.map((s) => SOURCE_TYPE_LABELS[s] ?? s)
    summary.push({
      label: 'Source',
      value: sources.length ? sources.join(', ') : 'All sources',
      active: sources.length > 0,
      fileLabel: listWords(sources),
    })
    const offices = officeFilter.map(officeWord)
    summary.push({
      label: 'Office',
      value: offices.length ? offices.join(', ') : 'All offices',
      active: offices.length > 0,
      fileLabel: `Office ${listWords(offices)}`,
    })
    // Only for a role that has the filter, like Owner above — otherwise the
    // About sheet would carry a row about a control that role never saw.
    if (canFilterBdm) {
      summary.push({
        label: 'BDM',
        value: bdmFilter.length ? (bdmNames.length ? bdmNames.join(', ') : 'Selected') : 'All leads',
        active: bdmFilter.length > 0,
        fileLabel: bdmNames.length === 1 && bdmNames[0] === 'No BDM' ? 'No BDM' : `BDM ${listWords(bdmNames)}`,
      })
    }
    const value = formatValueChip(minValue, maxValue)
    summary.push({ label: 'Quote value', value: value ?? 'Any', active: !!value, fileLabel: `Quote ${value}` })
    const term = debouncedSearch.trim()
    const searching = term.length >= MIN_QUERY_LENGTH
    summary.push({ label: 'Search', value: searching ? `“${term}”` : '—', active: searching, fileLabel: `Search ${term}` })
    return summary
  }, [
    onManagerScopeChange,
    managerScope,
    employee?.name,
    isOwnerViewer,
    statusFilter,
    showOwnerFilter,
    employeeFilter,
    employees,
    stageFilter,
    siteStageFilter,
    productFilter,
    pickedProductNames,
    sourceFilter,
    officeFilter,
    canFilterBdm,
    bdmFilter,
    bdmNames,
    minValue,
    maxValue,
    debouncedSearch,
  ])

  // Powers the "last touch" / recency line — independent of the filters
  // above (last-activity data doesn't change per filter), so fetched once
  // rather than refetched alongside leads.
  const lastActivityQuery = useCachedQuery(['dash', 'last-activity-per-lead'], fetchLastActivityPerLead)
  const lastActivityByLead = useMemo(() => {
    const map = new Map()
    const res = lastActivityQuery.result
    if (!res || res.error) return map
    ;(res.data ?? []).forEach((row) => {
      const existing = map.get(row.lead_id)
      if (!existing || new Date(row.created_at) > new Date(existing)) map.set(row.lead_id, row.created_at)
    })
    return map
  }, [lastActivityQuery.result])

  // `leads` is already server-filtered, server-searched (resolveLeadsSearchFilter)
  // and server-paginated by the fetch effect above — no client-side
  // re-filtering, and no client-side grouping either: the mobile list is a
  // flat, one-row-per-lead list now (the owner's call, 2026-09-09). The old
  // grouped-by-stage view spent a full sticky header on every stage present
  // in the page, which on a mixed page meant more header than list; the
  // stage is a chip on the row itself instead.

  function clearAllFilters() {
    setEmployeeFilter([])
    setStageFilter([])
    setSiteStageFilter([])
    setProductFilter([])
    setSourceFilter([])
    setOfficeFilter([])
    setBdmFilter([])
    setMinValueInput('')
    setMaxValueInput('')
  }

  const isTeamScope = managerScope === 'team'

  // Ids as strings: they're compared with, and persisted as, the strings the
  // checkboxes report.
  const ownerOptions = useMemo(() => employees.map((e) => ({ value: String(e.id), label: e.name })), [employees])

  // Each facet is defined ONCE and composed into two arrangements — a row of
  // labelled dropdowns at >=1024px, and on a phone two chips plus a "More
  // filters" sheet (where a row of eight is not a layout).
  //   Owner: only for a viewer who oversees more than one person (an owner, or
  //   a coordinator whose `employees` Dashboard has narrowed to their team).
  //   BDM: hidden while the company has no BDM to pick (then "No BDM" would be
  //   every lead), unless a saved pick is still applied, which must stay
  //   reachable to clear.
  const facets = [
    showOwnerFilter && employees.length > 0 && {
      key: 'owner', label: 'Owner', short: 'Owner', allLabel: 'All owners', firstNames: true,
      options: ownerOptions, selected: employeeFilter, onChange: setEmployeeFilter,
    },
    {
      key: 'stage', label: 'Lead stage', short: 'Stage', allLabel: 'All stages',
      options: STAGE_FILTER_OPTIONS, selected: stageFilter, onChange: setStageFilter,
    },
    {
      key: 'siteStage', label: 'Site stage', short: 'Site', allLabel: 'All site stages',
      options: SITE_STAGE_FILTER_OPTIONS, selected: siteStageFilter, onChange: setSiteStageFilter,
    },
    (productOptions.length > 0 || productFilter.length > 0) && {
      key: 'product', label: 'Product', short: 'Product', allLabel: 'All products',
      options: productOptions, selected: productFilter, onChange: setProductFilter,
    },
    {
      key: 'source', label: 'Source', short: 'Source', allLabel: 'All sources',
      options: SOURCE_FILTER_OPTIONS, selected: sourceFilter, onChange: setSourceFilter,
    },
    canFilterBdm && (bdmOptions.length > 1 || bdmFilter.length > 0) && {
      key: 'bdm', label: 'BDM', short: 'BDM', allLabel: 'All leads', firstNames: true,
      options: bdmOptions, selected: bdmFilter, onChange: setBdmFilter,
    },
    CONFIG.offices && {
      key: 'office', label: 'Office', short: 'Office', allLabel: 'All offices',
      options: OFFICE_FILTER_OPTIONS, selected: officeFilter, onChange: setOfficeFilter,
    },
  ].filter(Boolean)

  const chosenOf = (f) => f.options.filter((o) => f.selected.includes(o.value))
  // What a dropdown reads: "All stages", the one pick, or "3 selected".
  const summaryOf = (f) => {
    const c = chosenOf(f)
    if (c.length === 0) return f.selected.length ? 'Selected' : f.allLabel
    return c.length === 1 ? c[0].label : `${c.length} selected`
  }
  // What a chip reads once something is picked: "Stage: Negotiation".
  const chipLabel = (f) => {
    const c = chosenOf(f)
    if (!f.selected.length) return f.short
    if (!c.length) return `${f.short}: selected`
    const words = c.map((o) => (f.firstNames && o.label !== 'No BDM' ? o.label.split(' ')[0] : o.label))
    return `${f.short}: ${listWords(words)}`
  }
  const togglePick = (f, value) => {
    const next = new Set(f.selected)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    f.onChange(f.options.filter((o) => next.has(o.value)).map((o) => o.value))
  }

  // A phone shows two chips: Stage, and Owner — or Source for anyone without an
  // Owner filter (a sales exec, a BDM). Everything else lives in the sheet.
  const chipFacets = [facets.find((f) => f.key === 'stage'), facets.find((f) => f.key === 'owner') ?? facets.find((f) => f.key === 'source')]
  const valueLabel = formatValueChip(minValueInput, maxValueInput)
  const moreActive = facets.filter((f) => !chipFacets.includes(f) && f.selected.length > 0).length + (valueLabel ? 1 : 0)
  const anyFilter = facets.some((f) => f.selected.length > 0) || !!valueLabel

  // The phone's sheets: 'more' is the list of every filter; 'pick' is one
  // filter's checklist (opened from a chip, or from a field in 'more' — and
  // then Done goes back to 'more').
  const [sheet, setSheet] = useState(null)
  useEffect(() => {
    if (!sheet) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setSheet(null)
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [sheet])
  const pickFacet = sheet?.type === 'pick' ? facets.find((f) => f.key === sheet.key) : null
  const closeSheet = () => setSheet(null)
  const doneSheet = () => setSheet(sheet?.from === 'more' ? { type: 'more' } : null)

  const sheetField = (f) => (
    <div key={f.key} className="vip-ll-field">
      <span className="vip-ll-label">{f.label}</span>
      <button
        type="button"
        className={f.selected.length ? 'vip-ll-dd vip-ll-on' : 'vip-ll-dd'}
        aria-label={f.label}
        onClick={() => setSheet({ type: 'pick', key: f.key, from: 'more' })}
      >
        <span className="vip-ll-dd-text">{summaryOf(f)}</span>
        <LaIcon name="down" size={15} />
      </button>
    </div>
  )

  const quoteInputs = (
    <div className="vip-ll-pair">
      <NumPadInput
        variant="decimal"
        label="Min quote value"
        type="number"
        min="0"
        placeholder="Min"
        value={minValueInput}
        onChange={(e) => setMinValueInput(e.target.value)}
      />
      <NumPadInput
        variant="decimal"
        label="Max quote value"
        type="number"
        min="0"
        placeholder="Max"
        value={maxValueInput}
        onChange={(e) => setMaxValueInput(e.target.value)}
      />
    </div>
  )

  const sheetNode = !sheet
    ? null
    : createPortal(
        <>
          <div className="vip-ll-backdrop" onClick={closeSheet} />
          <div className="vip-ll-sheet" role="dialog" aria-modal="true" aria-label={pickFacet ? pickFacet.label : 'Filters'}>
            <div className="vip-ll-sheet-handle" aria-hidden="true" />
            {pickFacet ? (
              <>
                <div className="vip-ll-sheet-head">
                  <h3 className="vip-ll-sheet-title">{pickFacet.label}</h3>
                </div>
                <div className="vip-ll-sheet-body">
                  {pickFacet.options.map((o) => (
                    <label key={o.value} className="vip-ll-opt">
                      <input type="checkbox" checked={pickFacet.selected.includes(o.value)} onChange={() => togglePick(pickFacet, o.value)} />
                      <span className="vip-ll-ck" aria-hidden="true">
                        <LaIcon name="check" size={14} strokeWidth={3} />
                      </span>
                      <span className="vip-ll-opt-text">
                        {pickFacet.key === 'stage' ? <span className={stageChipClass(o.value)}>{o.label}</span> : o.label}
                      </span>
                    </label>
                  ))}
                </div>
                <div className="vip-ll-sheet-foot vip-ll-sheet-foot-2">
                  <button type="button" className="vip-btn vip-btn-secondary" disabled={!pickFacet.selected.length} onClick={() => pickFacet.onChange([])}>
                    Clear
                  </button>
                  <button type="button" className="vip-btn" onClick={doneSheet}>
                    Done
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="vip-ll-sheet-head">
                  <h3 className="vip-ll-sheet-title">Filters</h3>
                  <button type="button" className="vip-ll-link" onClick={clearAllFilters}>
                    Reset
                  </button>
                </div>
                <div className="vip-ll-sheet-body">
                  {facets.filter((f) => f.key !== 'bdm' && f.key !== 'office').map(sheetField)}
                  <div className="vip-ll-pair">{facets.filter((f) => f.key === 'bdm' || f.key === 'office').map(sheetField)}</div>
                  <div className="vip-ll-field">
                    <span className="vip-ll-label">Quote value (₹)</span>
                    {quoteInputs}
                  </div>
                </div>
                <div className="vip-ll-sheet-foot">
                  <button type="button" className="vip-btn" onClick={closeSheet}>
                    {loading ? 'Show leads' : `Show ${totalCount.toLocaleString('en-IN')} lead${totalCount === 1 ? '' : 's'}`}
                  </button>
                </div>
              </>
            )}
          </div>
        </>,
        document.body
      )

  // "Whose leads", for a sales manager only — RLS alone can't say "just my own"
  // vs "just my team's" for that role, since both are legitimately visible to
  // them. Under the title on a phone; beside Download Excel on desktop.
  const scopeSeg = onManagerScopeChange && (
    <div className="vip-ll-seg" role="group" aria-label="Whose leads">
      {[
        ['my', 'My leads'],
        ['team', 'Team leads'],
      ].map(([value, label]) => (
        <button
          key={value}
          type="button"
          className={(value === 'team') === isTeamScope ? 'vip-ll-seg-btn vip-ll-seg-on' : 'vip-ll-seg-btn'}
          aria-pressed={(value === 'team') === isTeamScope}
          onClick={() => onManagerScopeChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  )

  // "Active / Closed" — the one question asked on nearly every visit, so it
  // sits beside the search at both widths.
  const statusSeg = (
    <div className="vip-ll-seg vip-ll-status" role="group" aria-label="Status">
      {[
        ['', 'All'],
        ['active', 'Active'],
        ['inactive', 'Closed'],
      ].map(([value, label]) => (
        <button
          key={label}
          type="button"
          className={statusFilter === value ? 'vip-ll-seg-btn vip-ll-seg-on' : 'vip-ll-seg-btn'}
          aria-pressed={statusFilter === value}
          onClick={() => setStatusFilter(value)}
        >
          {label}
        </button>
      ))}
    </div>
  )

  // True total from the server (`count: 'exact'`, computed after every
  // filter/search but before .range()) — not leads.length, which is only what
  // has loaded so far.
  const countText = totalCount === 0 ? 'No leads' : `${totalCount.toLocaleString('en-IN')} lead${totalCount === 1 ? '' : 's'}`
  const showExport = canExport && !loading && !error && totalCount > 0
  const exportNote = exportDone?.filtersKey === filtersKey ? exportDone : null

  const emptyOrLoading = loading ? (
    <p className="vip-ll-empty">Loading…</p>
  ) : error ? null : leads.length === 0 ? (
    <p className="vip-ll-empty">No leads match these filters.</p>
  ) : null

  const tail = (
    <ListTail
      hasMore={hasMore}
      loading={moreHere.loading}
      error={moreHere.error}
      onMore={loadMore}
      total={totalCount}
    />
  )

  // A lead's products, first one by name, the rest as "+N".
  function productCell(lead) {
    const names = productsOf(leadProductIds(lead), productMap).map((p) => p.name)
    if (names.length === 0) return '—'
    return <span className="vip-ll-tag">{names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0]}</span>
  }

  return (
    <div className="vip-ll">
      <div className="vip-ll-head">
        <div className="vip-ll-titleblock">
          <h2 className="vip-ll-title">{title}</h2>
          <div className="vip-ll-sub">
            {loading ? ' ' : countText}
            {exportNote && (
              <span role="status">
                {' '}
                · Downloaded {exportNote.count.toLocaleString('en-IN')} lead{exportNote.count === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
        <div className="vip-ll-head-right">
          {scopeSeg && <div className="vip-only-desktop vip-ll-scope-d">{scopeSeg}</div>}
          {/* One button for both widths — one flag, read once (see the
              canExport note above). */}
          {showExport && (
            <button type="button" className="vip-ll-xl" onClick={() => setExportOpen(true)}>
              <LaIcon name="download" size={15} />
              <span className="vip-ll-xl-short">Excel</span>
              <span className="vip-ll-xl-long">Download Excel ({totalCount.toLocaleString('en-IN')})</span>
            </button>
          )}
        </div>
      </div>

      {scopeSeg && <div className="vip-only-mobile vip-ll-scope-m">{scopeSeg}</div>}

      <div className="vip-ll-toolbar">
        <div className="vip-ll-box">
          <span className="vip-ll-box-ic">
            <LaIcon name="search" size={18} />
          </span>
          <input
            className="vip-ll-input"
            type="search"
            name="leads-search"
            autoComplete="off"
            aria-label="Search leads by party, site, or owner"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by party, site, or owner…"
          />
          {search && (
            <button type="button" className="vip-ll-clear" aria-label="Clear search" onClick={() => setSearch('')}>
              <LaIcon name="x" size={16} />
            </button>
          )}
        </div>
        {statusSeg}
      </div>

      {/* Desktop: every facet, permanently visible, one labelled row. */}
      <div className="vip-only-desktop vip-ll-filterbar">
        {facets.map((f) => (
          <div key={f.key} className="vip-ll-field">
            <span className="vip-ll-label">{f.label}</span>
            <MultiSelectFilter label={f.label} allLabel={f.allLabel} options={f.options} selected={f.selected} onChange={f.onChange} />
          </div>
        ))}
        <div className="vip-ll-field vip-ll-field-wide">
          <span className="vip-ll-label">Quote value (₹)</span>
          {quoteInputs}
        </div>
        {anyFilter && (
          <button type="button" className="vip-ll-link vip-ll-clearall" onClick={clearAllFilters}>
            Clear filters
          </button>
        )}
      </div>

      {/* Phone: two chips and the rest in a sheet. */}
      <div className="vip-only-mobile vip-ll-chips">
        {chipFacets.filter(Boolean).map((f) => (
          <button
            key={f.key}
            type="button"
            className={f.selected.length ? 'vip-ll-chip vip-ll-on' : 'vip-ll-chip'}
            onClick={() => setSheet({ type: 'pick', key: f.key, from: null })}
          >
            {chipLabel(f)}
            <LaIcon name="down" size={13} />
          </button>
        ))}
        <button type="button" className={moreActive ? 'vip-ll-chip vip-ll-on' : 'vip-ll-chip'} onClick={() => setSheet({ type: 'more' })}>
          <LaIcon name="tune" size={15} />
          {moreActive ? `More filters · ${moreActive}` : 'More filters'}
        </button>
        {anyFilter && (
          <button type="button" className="vip-ll-link" onClick={clearAllFilters}>
            Clear
          </button>
        )}
      </div>

      {searchCapped && (
        <p className="vip-ll-cap">Showing the first 50 matches per category — refine your search for a complete list.</p>
      )}

      {error && <p className="vip-error" role="alert">{error}</p>}
      {exportOpen && showExport && (
        <LeadExportPanel
          totalCount={totalCount}
          listParams={listParams}
          filterSummary={exportFilterSummary}
          exportedBy={employee?.name}
          onClose={() => setExportOpen(false)}
          onDone={(count) => {
            setExportOpen(false)
            setExportDone({ count, filtersKey })
          }}
        />
      )}

      {/* Phone: a two-line row per lead — name and stage, then site · owner and
          the value with how long since the last touch. */}
      <div className="vip-only-mobile">
        {emptyOrLoading ? (
          <div className="vip-ll-card">{emptyOrLoading}</div>
        ) : error ? null : (
          <>
            <div className="vip-ll-card">
              {leads.map((lead) => {
                const recency = recencyInfo(lead, lastActivityByLead)
                const stage = lead.current_stage ?? 'calling'
                const site = leadSiteLabel(lead)
                return (
                  <Link key={lead.id} to={`/leads/${lead.id}`} className="vip-ll-row">
                    <div className="vip-ll-r1">
                      <span className="vip-ll-name">
                        <span className="vip-ll-name-text">{partyLabel(lead)}</span>
                        {leadLabels.get(lead.id) && <span className="vip-lead-label">{leadLabels.get(lead.id)}</span>}
                        <BdmChip bdmEmployeeId={lead.bdm_employee_id} />
                        {isWonImportLead(lead) && <span className="vip-role-tag">Imported won lead</span>}
                      </span>
                      <span className={stageChipClass(stage)}>{stageLabel(stage)}</span>
                    </div>
                    <div className="vip-ll-r2">
                      <span className="vip-ll-rsub">
                        {/* A pool lead only reaches this list on a BDM's My
                            Leads (includePoolLeads) — say where it is, not
                            "Unassigned". */}
                        <span className="vip-ll-rsub-text">{isPoolLead(lead) ? site : [site, lead.employees?.name].filter(Boolean).join(' · ')}</span>
                        {isPoolLead(lead) && <span className="vip-ll-awt">Awaiting assignment</span>}
                      </span>
                      <span className="vip-ll-rr">
                        <span className="vip-ll-val">{formatLeadValue(lead)}</span>
                        <span className={recency.isStale ? 'vip-ll-rec vip-stale' : 'vip-ll-rec'}>{recency.label}</span>
                      </span>
                    </div>
                  </Link>
                )
              })}
            </div>
            {leads.length > 0 && tail}
          </>
        )}
      </div>

      {/* Desktop: ten real columns across the card's full width; the header row
          stays at the top while you scroll. */}
      <div className="vip-only-desktop">
        {emptyOrLoading ? (
          <div className="vip-ll-card">{emptyOrLoading}</div>
        ) : error ? null : (
          <div className="vip-ll-card">
            <div className="vip-ll-tablewrap">
              <div className="vip-ll-table">
                <div className="vip-ll-thead">
                  <span>Party</span>
                  <span>Site</span>
                  <span>Owner</span>
                  <span>Stage</span>
                  <span>Site stage</span>
                  <span>Product</span>
                  <span>Source</span>
                  <span>Office</span>
                  <span className="vip-ll-num">Value</span>
                  <span className="vip-ll-num">Last touch</span>
                </div>
                {leads.map((lead) => {
                  const recency = recencyInfo(lead, lastActivityByLead)
                  const siteStage = lead.sites?.site_stage
                  return (
                    <Link key={lead.id} to={`/leads/${lead.id}`} className="vip-ll-trow">
                      <span className="vip-ll-party">
                        <span className="vip-ll-name-text">{partyLabel(lead)}</span>
                        <BdmChip bdmEmployeeId={lead.bdm_employee_id} />
                        {isWonImportLead(lead) && <span className="vip-role-tag">Imported won lead</span>}
                      </span>
                      <span className="vip-ll-cell">{siteLabel(lead)}</span>
                      <span className="vip-ll-cell">
                        {isPoolLead(lead) ? (
                          <span className="vip-ll-awt">Awaiting assignment</span>
                        ) : (
                          <EmployeeLink id={lead.owner_employee_id} name={lead.employees?.name} style={{ color: 'inherit' }} />
                        )}
                      </span>
                      <span>
                        <span className={stageChipClass(lead.current_stage ?? 'calling')}>{stageLabel(lead.current_stage ?? 'calling')}</span>
                      </span>
                      <span className="vip-ll-cell">{siteStage ? <span className="vip-ll-tag">{siteStage}</span> : '—'}</span>
                      <span className="vip-ll-cell">{productCell(lead)}</span>
                      <span className="vip-ll-cell">{SOURCE_TYPE_LABELS[lead.source_type] ?? lead.source_type ?? '—'}</span>
                      <span className="vip-ll-cell">
                        {lead.office_territory ? <span className="vip-ll-tag">{territoryLabel(lead.office_territory)}</span> : '—'}
                      </span>
                      <span className="vip-ll-val vip-ll-num">{formatLeadValue(lead)}</span>
                      <span className={recency.isStale ? 'vip-ll-rec vip-ll-num vip-stale' : 'vip-ll-rec vip-ll-num'}>{recency.label}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
            {leads.length > 0 && tail}
          </div>
        )}
      </div>

      {sheetNode}
    </div>
  )
}

// The end of the list: the sentinel that asks for the next page while it is
// within reach of the screen, then "Loading more…", a retry if that page
// failed, or "That's all N leads".
function ListTail({ hasMore, loading, error, onMore, total }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!hasMore || loading || error) return undefined
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onMore()
      },
      { rootMargin: '600px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loading, error, onMore])

  return (
    <div className="vip-ll-tail" ref={ref} role="status">
      {error ? (
        <button type="button" className="vip-ll-link" onClick={onMore}>
          Couldn’t load more — tap to try again
        </button>
      ) : hasMore || loading ? (
        <>
          <span className="vip-ll-spin" aria-hidden="true">
            <LaIcon name="spin" size={16} />
          </span>
          Loading more…
        </>
      ) : (
        `That’s all ${total.toLocaleString('en-IN')} lead${total === 1 ? '' : 's'}`
      )}
    </div>
  )
}

export default LeadsListCard
