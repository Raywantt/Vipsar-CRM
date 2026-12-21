import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { usePersistedFilterState } from '../hooks/usePersistedFilterState'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { useCachedQuery } from '../hooks/useCachedQuery'
import { fetchPartiesDirectory } from '../lib/screenQueries'
import { searchAll, MIN_QUERY_LENGTH } from '../lib/searchQueries'
import { stageLabel } from '../lib/leadStageOptions'
import { leadDisplayName } from '../lib/leadName'
import { mostRecentLeadByParty } from '../lib/partyQueries'
import { errorMessage } from '../lib/errorMessage'
import { canOpenArchitectProfiles, isBdm } from '../lib/roles'
import { portfolioTag } from '../lib/architectStats'
import { useAuth } from '../contexts/AuthContext'
import EmployeeLink from '../components/EmployeeLink'
import BdmChip from '../components/BdmChip'
import { useLeadLabels } from '../hooks/useLeadLabels'
import { LaIcon } from '../components/LogActivityIcons'

const SEARCH_DEBOUNCE_MS = 350

// How a party type reads on this screen — capitalised, in the order the type
// chips run. party_type is a fixed 6-value DB CHECK constraint (see
// Schema/tostem_crm_schema.sql), so this is a static list: the filter has no
// full downloaded directory to discover values from. (partyTypeLabel in
// partyTypeOptions.js is lowercase on purpose, for use mid-sentence; a chip or
// a row's sub-line is not mid-sentence.)
const PARTY_TYPES = [
  { value: 'client', label: 'Client' },
  { value: 'architect', label: 'Architect' },
  { value: 'firm', label: 'Architect firm' },
  { value: 'builder', label: 'Builder' },
  { value: 'pmc', label: 'PMC' },
  { value: 'other', label: 'Other' },
]
const PARTY_TYPE_LABELS = Object.fromEntries(PARTY_TYPES.map((t) => [t.value, t.label]))

// Phone only — the chips that narrow the stacked lists to one. Desktop shows
// all three side by side and has no chips.
const SCOPES = [
  { value: 'all', label: 'All' },
  { value: 'leads', label: 'Leads' },
  { value: 'parties', label: 'Parties' },
  { value: 'sites', label: 'Sites' },
]

// Map<partyId, Map<employeeId, employeeName>> — keyed by id (not just a Set
// of names) so the "Worked with" list can link each name to /employees/:id.
function buildEmployeeMap(links) {
  const map = new Map()
  links.forEach((lead) => {
    const employeeId = lead.owner_employee_id
    const employeeName = lead.employees?.name
    if (!employeeId || !employeeName) return
    ;[lead.party_id, lead.other_party_id, lead.referred_by_party_id].forEach((partyId) => {
      if (!partyId) return
      if (!map.has(partyId)) map.set(partyId, new Map())
      map.get(partyId).set(employeeId, employeeName)
    })
  })
  return map
}

function leadTitle(lead) {
  return leadDisplayName(lead)
}

// The first letters of a name's first two words ("Mehra & Sons" → "MS"). A
// stand-in avatar, not an identity — the same look the other v2 rows use.
function avatarLetters(name) {
  const words = String(name ?? '')
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w))
  if (words.length === 0) return '?'
  return (words[0][0] + (words[1]?.[0] ?? '')).toUpperCase()
}

// "Model Town, 14 · Rahul Sharma" — where the lead is, then who owns it.
function leadSubline(lead) {
  const site = lead.sites
  const where = [site?.locality, site?.house_no].filter(Boolean).join(', ') || site?.nickname || ''
  return [where, lead.employees?.name].filter(Boolean).join(' · ')
}

// Persisted across a "click into a result, then Back" round trip, reset on
// a fresh nav-link visit — see usePersistedFilterState's own header comment.
const FILTERS_STORAGE_KEY = 'vip-filters:search'

// "Nothing yet", shared so memoised maps don't rebuild every render. Never mutated.
const NO_ROWS = []

function Search() {
  useBrandV2Page()
  const { employee } = useAuth()
  const viewerIsBdm = isBdm(employee?.role)
  const viewerOpensArchitects = canOpenArchitectProfiles(employee?.role)
  const [term, setTerm] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'term', '')
  const [results, setResults] = useState({ sites: [], leads: [] })
  const [searching, setSearching] = useState(false)
  // A client with more than one lead gets a short label on each (leadLabel.js).
  const leadLabels = useLeadLabels(results.leads.map((l) => l.party_id))

  // Server-side now — see fetchRecentParties/searchParties in
  // partyQueries.js. `parties` holds whichever of the two is currently
  // showing (recent, below MIN_QUERY_LENGTH; search results, at or above
  // it) — there's no more client-side filtering over a fully-downloaded
  // directory. `leadsDirectory` is scoped to just those parties' ids
  // (fetchLeadsForParties), not a full unbounded `leads` scan.
  const [typeFilter, setTypeFilter] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'typeFilter', '')
  // Phone-only — which list the chips narrow to ('all' stacks the three).
  const [scope, setScope] = usePersistedFilterState(FILTERS_STORAGE_KEY, 'scope', 'all')

  // Not persisted — derived from `term` via the debounce effect below.
  // Seeded from term's own restored value so a POP-navigation round trip
  // doesn't wait out a debounce delay before showing the right results
  // again. Same pattern LeadsListCard.jsx uses for its own search box.
  const [debouncedTerm, setDebouncedTerm] = useState(term)

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedTerm(term), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
  }, [term])

  const hasPartySearch = debouncedTerm.trim().length >= MIN_QUERY_LENGTH

  // Parties: recent-or-search, then the leads scoped to whichever parties
  // came back, as one answer (fetchPartiesDirectory). Remembered on the device
  // (instant open) for the recent list; a typed search isn't stored — every
  // distinct term would become its own saved copy.
  const partyTerm = hasPartySearch ? debouncedTerm : ''
  const directoryParams = useMemo(() => ({ term: partyTerm, typeFilter }), [partyTerm, typeFilter])
  const directoryQuery = useCachedQuery(
    ['search', 'parties', partyTerm, typeFilter],
    () => fetchPartiesDirectory(directoryParams),
    { persist: !hasPartySearch }
  )
  const directory = directoryQuery.result
  const partiesLoading = directory === undefined
  const partiesError = directory?.error ? errorMessage(directory.error) : null
  const parties = directory?.data?.parties ?? NO_ROWS
  const partiesCapped = directory?.data?.capped ?? false
  const leadsDirectory = directory?.data?.leads ?? NO_ROWS

  // Leads/Sites results — unchanged: still its own debounced DB round-trip
  // via searchAll, gated on the raw (not debounced) term with its own
  // internal 350ms timer, same as before this pass.
  useEffect(() => {
    if (term.trim().length < MIN_QUERY_LENGTH) {
      setResults({ sites: [], leads: [] })
      setSearching(false)
      return
    }

    let active = true
    setSearching(true)

    const timeout = setTimeout(() => {
      // A BDM's own pool leads are theirs to find; for everyone else a lead
      // still waiting in the pool stays off this list (src/lib/poolLeads.js).
      searchAll(term, { includePool: viewerIsBdm }).then((res) => {
        if (!active) return
        setResults({ sites: res.sites, leads: res.leads })
        setSearching(false)
      })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      active = false
      clearTimeout(timeout)
    }
  }, [term, viewerIsBdm])

  const employeeMap = useMemo(() => buildEmployeeMap(leadsDirectory), [leadsDirectory])
  const partyLeadMap = useMemo(() => mostRecentLeadByParty(leadsDirectory), [leadsDirectory])

  const hasQuery = term.trim().length >= MIN_QUERY_LENGTH
  const listsReady = hasQuery && hasPartySearch && !searching && !partiesLoading && !partiesError
  const nothingFound =
    listsReady && typeFilter === '' && results.leads.length === 0 && results.sites.length === 0 && parties.length === 0

  // Counts on the scope chips only once every list has answered.
  const counts = listsReady
    ? { leads: results.leads.length, parties: parties.length, sites: results.sites.length }
    : null

  // On a phone a list is hidden when the chips are narrowed to another one;
  // desktop ignores `scope` and always lays the three out side by side.
  const groupClass = (name) => (scope !== 'all' && scope !== name ? 'vip-sr-group vip-sr-off' : 'vip-sr-group')

  // Nothing typed: desktop shows a hint where Leads and Sites will appear.
  // A phone shows it only when the chips are narrowed to that list ('all'
  // adds vip-sr-hint-wide, which is hidden below 1024px).
  const hintGroupClass = (name) => `${groupClass(name)}${scope === 'all' ? ' vip-sr-hint-wide' : ''}`

  // A list with no matches is left out of the phone's stacked 'All' view
  // (hidden below 1024px); desktop keeps its column, with a line saying so.
  const emptyGroupClass = (name, count) => `${groupClass(name)}${count === 0 && scope === 'all' ? ' vip-sr-none-all' : ''}`

  const rowsEmpty = (text) => <p className="vip-sr-empty">{text}</p>

  return (
    <div className="vip-wide vip-sr vip-pad-fab-overhang">
      <div className="vip-sr-titleblock">
        <h1 className="vip-sr-title">Search</h1>
        <div className="vip-sr-sub">Leads, parties, sites</div>
      </div>

      <div className="vip-sr-box">
        <span className="vip-sr-box-ic" aria-hidden="true">
          <LaIcon name="search" size={18} />
        </span>
        <input
          className="vip-sr-input"
          type="search"
          name="global-search"
          autoComplete="off"
          aria-label="Search leads, parties, sites"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Name, mobile, locality"
          autoFocus
        />
        {term && (
          <button type="button" className="vip-sr-clear" aria-label="Clear search" onClick={() => setTerm('')}>
            <LaIcon name="x" size={16} />
          </button>
        )}
      </div>

      <div className="vip-sr-scope" role="group" aria-label="Show">
        {SCOPES.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className="vip-sr-sc"
            aria-pressed={scope === opt.value}
            onClick={() => setScope(opt.value)}
          >
            {opt.label}
            {counts && opt.value !== 'all' && <b>{counts[opt.value]}</b>}
          </button>
        ))}
      </div>

      {hasQuery && searching && (
        <div className="vip-sr-card vip-sr-wide">
          <p className="vip-sr-empty">Searching leads &amp; sites…</p>
        </div>
      )}

      {nothingFound ? (
        <div className="vip-sr-card vip-sr-wide">
          <p className="vip-sr-empty">
            No matching leads, parties or sites.
            <span>Check the spelling, or try a mobile number or locality.</span>
          </p>
        </div>
      ) : (
        <div className="vip-sr-lists">
          {/* ---------------- Leads ---------------- */}
          {!hasQuery ? (
            <div className={hintGroupClass('leads')}>
              <div className="vip-sr-card vip-sr-hint">{rowsEmpty('Type a name, mobile or locality to search leads.')}</div>
            </div>
          ) : (
            !searching && (
              <div className={emptyGroupClass('leads', results.leads.length)}>
                <section className="vip-sr-card">
                  <h2 className="vip-sr-head">Leads · {results.leads.length}</h2>
                  {results.leads.length === 0 && rowsEmpty('No matching leads.')}
                  {results.leads.map((lead) => (
                    <Link key={lead.id} to={`/leads/${lead.id}`} className="vip-sr-row">
                      <span className="vip-sr-av vip-sr-av-t">{avatarLetters(leadTitle(lead))}</span>
                      <div className="vip-sr-main">
                        <div className="vip-sr-rt">
                          {leadTitle(lead)}
                          {leadLabels.get(lead.id) && <span className="vip-lead-label">{leadLabels.get(lead.id)}</span>}
                          <BdmChip bdmEmployeeId={lead.bdm_employee_id} />
                        </div>
                        {leadSubline(lead) && <div className="vip-sr-rs">{leadSubline(lead)}</div>}
                      </div>
                      <span className="vip-sr-stg">{stageLabel(lead.current_stage ?? 'calling')}</span>
                    </Link>
                  ))}
                </section>
              </div>
            )
          )}

          {/* ---------------- Parties ---------------- */}
          <div className={groupClass('parties')}>
            <section className="vip-sr-card">
              <h2 className="vip-sr-head">{hasPartySearch && !partiesLoading ? `Parties · ${parties.length}` : 'Parties'}</h2>

              <div className="vip-sr-types" role="group" aria-label="Party type">
                <button type="button" className="vip-sr-tc" aria-pressed={typeFilter === ''} onClick={() => setTypeFilter('')}>
                  All
                </button>
                {PARTY_TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className="vip-sr-tc"
                    aria-pressed={typeFilter === t.value}
                    onClick={() => setTypeFilter(t.value)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {!partiesLoading && !partiesError && (
                <p className="vip-sr-note">
                  {hasPartySearch
                    ? `${parties.length} matching part${parties.length === 1 ? 'y' : 'ies'}`
                    : `${parties.length} most recently added`}
                </p>
              )}
              {partiesError && <p className="vip-error vip-sr-pad" role="alert">{partiesError}</p>}

              {partiesLoading ? (
                rowsEmpty(hasPartySearch ? 'Searching…' : 'Loading…')
              ) : partiesError ? null : parties.length === 0 ? (
                rowsEmpty(hasPartySearch ? 'No parties found.' : 'No parties yet.')
              ) : (
                parties.map((party) => {
                  const leadId = partyLeadMap.get(party.id)
                  const employees = employeeMap.has(party.id) ? [...employeeMap.get(party.id).entries()] : []
                  const tag = portfolioTag(party, employee?.id)
                  const rowContent = (
                    <>
                      <span className="vip-sr-av">{avatarLetters(party.name)}</span>
                      <div className="vip-sr-main">
                        <div className="vip-sr-rt">
                          {party.name}
                          {tag && <span className="vip-sr-tag">{tag}</span>}
                        </div>
                        <div className="vip-sr-rs">
                          {[PARTY_TYPE_LABELS[party.party_type] ?? party.party_type, party.mobile].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="vip-sr-owner">
                        {employees.length === 0
                          ? '—'
                          : employees.map(([empId, empName], i) => (
                              <span key={empId}>
                                <EmployeeLink id={empId} name={empName} style={{ color: 'inherit' }} />
                                {i < employees.length - 1 ? ', ' : ''}
                              </span>
                            ))}
                      </div>
                    </>
                  )
                  // An architect opens their profile (every sales role may — owner's
                  // ruling at BDM.md Step 4) rather than whichever lead they last
                  // appeared on as the lead's own party, which for an architect is
                  // rarely the useful destination. The RFQ desk can't open profiles
                  // (owner's ruling, 2026-10-06), so for them an architect is an
                  // ordinary row: its lead if they can read one, else plain text.
                  if (party.party_type === 'architect' && viewerOpensArchitects) {
                    return (
                      <Link key={party.id} to={`/architects/${party.id}`} className="vip-sr-row">
                        {rowContent}
                      </Link>
                    )
                  }
                  return leadId ? (
                    <Link key={party.id} to={`/leads/${leadId}`} className="vip-sr-row">
                      {rowContent}
                    </Link>
                  ) : (
                    <div key={party.id} className="vip-sr-row vip-sr-row-plain">
                      {rowContent}
                    </div>
                  )
                })
              )}
            </section>
            {partiesCapped && (
              <p className="vip-sr-cap">Showing the first 50 matching parties — refine your search for a complete list.</p>
            )}
          </div>

          {/* ---------------- Sites ---------------- */}
          {!hasQuery ? (
            <div className={hintGroupClass('sites')}>
              <div className="vip-sr-card vip-sr-hint">{rowsEmpty('…and sites.')}</div>
            </div>
          ) : (
            !searching && (
              <div className={emptyGroupClass('sites', results.sites.length)}>
                <section className="vip-sr-card">
                  <h2 className="vip-sr-head">Sites · {results.sites.length}</h2>
                  {results.sites.length === 0 && rowsEmpty('No matching sites.')}
                  {results.sites.map((site) => (
                    <div key={site.id} className="vip-sr-row vip-sr-row-plain">
                      <span className="vip-sr-av" aria-hidden="true">
                        <LaIcon name="pin" size={18} />
                      </span>
                      <div className="vip-sr-main">
                        <div className="vip-sr-rt">{site.nickname || site.locality || `Site #${site.id}`}</div>
                        <div className="vip-sr-rs">
                          {[site.locality, site.house_no, site.areas?.area_name].filter(Boolean).join(', ') || '—'}
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}

export default Search
