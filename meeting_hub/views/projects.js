/**
 * Mission Cockpit & Knowledge View Component (Phase 3 Project Hub)
 * 
 * Replaces legacy KPI project base with an actionable Mission Cockpit:
 * - Dynamic Header: Title, status, open actions count, amber "to fold" count, next meeting
 * - Meeting Stream (always open, default view):
 *     1. Up next: prep (<=48h) with workstream context & prep checklist dots
 *     2. Just happened: fold (amber) with distinct capture/inbox states
 *     3. Folded: collapsed 1-line strip, expandable
 * - Knowledge Tabs below the stream (collapsed by default):
 *     Workstreams, Decisions, Actions, Contacts, Brief
 */
import { Icons } from '../ui/icons.js';

export class ProjectsView {
  constructor({ container, store, onSelectMeeting, now } = {}) {
    this.container = container;
    this.store = store;
    this.onSelectMeeting = onSelectMeeting;
    this.now = now || null;
    this.currentProjectId = 'ge-enterprise';
    this.currentSubTab = null; // 'workstreams' | 'decisions' | 'actions' | 'contacts' | 'brief'
    this.isFoldedOpen = false;
    this.actionOwnerFilter = 'all';
    this.actionStatusFilter = 'open';
    this.decisionWsFilter = 'all';
    this.searchQuery = '';
    this._renderSeq = 0;
    this._renderedProjectId = null;
  }

  setSearchQuery(q) {
    this.searchQuery = (q || '').trim().toLowerCase();
    this.render();
  }

  setProject(projectId, renderImmediately = true) {
    if (!projectId) return;
    this.currentProjectId = projectId;
    if (renderImmediately) {
      this.render(projectId);
    }
  }

  setTab(tab, renderImmediately = true) {
    this.currentSubTab = tab || null;
    if (renderImmediately) {
      this.render();
    }
  }

  // Alias for backward compatibility
  setClient(clientId) {
    this.setProject(clientId);
  }

  selectNextMeeting() {
    const cards = Array.from(this.container.querySelectorAll('[data-event-id]'));
    if (cards.length === 0) return;
    const currentId = this.store?.selectedEventId;
    let nextIdx = 0;
    if (currentId) {
      const idx = cards.findIndex(c => c.dataset.eventId === currentId);
      if (idx >= 0 && idx < cards.length - 1) {
        nextIdx = idx + 1;
      }
    }
    const nextCard = cards[nextIdx];
    if (nextCard && this.onSelectMeeting) {
      this.onSelectMeeting(nextCard.dataset.eventId);
    }
  }

  selectPreviousMeeting() {
    const cards = Array.from(this.container.querySelectorAll('[data-event-id]'));
    if (cards.length === 0) return;
    const currentId = this.store?.selectedEventId;
    let prevIdx = 0;
    if (currentId) {
      const idx = cards.findIndex(c => c.dataset.eventId === currentId);
      if (idx > 0) {
        prevIdx = idx - 1;
      } else {
        prevIdx = cards.length - 1;
      }
    }
    const prevCard = cards[prevIdx];
    if (prevCard && this.onSelectMeeting) {
      this.onSelectMeeting(prevCard.dataset.eventId);
    }
  }

  async render(targetProjectId = null) {
    if (!this.container) return;
    if (targetProjectId) {
      this.currentProjectId = targetProjectId;
    } else if (typeof AppState !== 'undefined' && AppState.missionId) {
      this.currentProjectId = AppState.missionId;
    }
    const seq = ++this._renderSeq;
    const currentId = this.currentProjectId;

    // Immediately clear stale HTML when switching to a different mission
    if (!this._renderedProjectId || this._renderedProjectId !== currentId) {
      this.container.innerHTML = `
        <div style="padding: 28px; display: flex; align-items: center; gap: 10px; color: var(--muted-foreground); font-size: 13px;">
          <span style="display: inline-block; width: 14px; height: 14px; border: 2px solid var(--border); border-top-color: var(--pink-600); border-radius: 50%; animation: spin 0.8s linear infinite;"></span>
          <span>Loading mission cockpit for <b>${this._escape(currentId)}</b>...</span>
        </div>
      `;
    }

    let data;
    try {
      // Retrieve full cockpit data from system of record
      data = await this.store.getMissionHubData(currentId, this.now || new Date());
      if (seq !== this._renderSeq) return;
    } catch (err) {
      console.warn(`[ProjectsView] Error loading mission data for ${currentId}:`, err);
      if (seq !== this._renderSeq) return;
      data = {
        mission: { id: currentId, name: currentId },
        summary: {},
        lanes: { prep: [], fold: [], folded: [], hidden: [] },
        inboxStatus: { pendingCount: 0, files: [] },
        openActionsCount: 0,
        toFoldCount: 0,
        nextMeeting: null
      };
    }

    const mission = data.mission || { id: currentId, name: currentId };
    const summary = data.summary || {};
    const lanes = data.lanes || { prep: [], fold: [], folded: [], hidden: [] };
    const inboxStatus = data.inboxStatus || { pendingCount: 0, files: [] };

    // Registry missions for dropdown
    const registry = await this.store.getMissionsRegistry();
    if (seq !== this._renderSeq) return;
    const allMissions = Array.isArray(registry) ? registry : (registry?.missions || []);

    // Filter lanes by search query if present
    let prepMeetings = lanes.prep;
    let foldMeetings = lanes.fold;
    let foldedMeetings = lanes.folded;

    if (this.searchQuery) {
      const q = this.searchQuery;
      const matchMeeting = (m) => {
        return (m.title || '').toLowerCase().includes(q) ||
               (m.series || '').toLowerCase().includes(q) ||
               (m.attendees || []).some(a => a.toLowerCase().includes(q));
      };
      prepMeetings = prepMeetings.filter(matchMeeting);
      foldMeetings = foldMeetings.filter(matchMeeting);
      foldedMeetings = foldedMeetings.filter(matchMeeting);
    }

    // Workstreams lookup map
    const workstreams = summary.workstreams || [];
    const openPoints = summary.openPoints || [];
    const actions = summary.actions || summary.actionMatrix || [];
    const decisions = summary.decisionRegister || summary.decisions || [];
    const contacts = summary.contacts || [];
    const links = summary.links || mission.links || mission.docSources || [];

    // Next meeting display text
    let nextMeetingText = 'No upcoming meeting in ≤48h';
    if (data.nextMeeting) {
      nextMeetingText = `${data.nextMeeting.date} ${data.nextMeeting.start} · ${data.nextMeeting.title}`;
    }

    try {
      this.container.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 16px;">
        
        <!-- 3.2 Cockpit Header -->
        <div class="cockpit-header">
          <div style="flex: 1; min-width: 280px;">
            <div class="cockpit-title-row">
              <span class="label" style="margin-bottom: 0;">Mission Cockpit</span>
              <span class="badge ${mission.archived ? 'sub' : 'ok'}" style="font-weight: 600;">
                ${mission.archived ? 'Archived' : 'Active Mission'}
              </span>
              <span class="badge" style="font-family: var(--font-mono); font-size: 11px;">
                ${this._escape(mission.id)}
              </span>
            </div>
            <h1 style="font: 600 24px/1.2 var(--font-sans); margin: 6px 0 2px 0;">
              ${this._escape(mission.name || mission.id)}
            </h1>
            <div class="cockpit-meta-row">
              <span class="badge ${data.openActionsCount > 0 ? '' : 'ok'}">
                ${data.openActionsCount} open action${data.openActionsCount !== 1 ? 's' : ''}
              </span>
              ${data.toFoldCount > 0 ? `
                <span class="badge amber" title="${data.toFoldCount} meeting(s) waiting to be folded into mission notes">
                  ${data.toFoldCount} to fold
                </span>
              ` : `
                <span class="badge ok" style="font-size: 11px;">All folded</span>
              `}
              <span style="font-family: var(--font-mono); font-size: 11.5px;">
                Next: <b>${this._escape(nextMeetingText)}</b>
              </span>
              <span class="sub" style="font-size: 11px; display: inline-flex; align-items: center; gap: 4px;" title="Mission notes folder in system of record">
                ${Icons.folder} ${this._escape(mission.directory || mission.id)}
              </span>
              ${links.length > 0 ? `
                <span style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                  ${links.slice(0, 3).map(l => `
                    <a href="${this._escape(l.url)}" target="_blank" rel="noopener" class="badge info" style="font-size: 11px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;" title="${this._escape(l.notes || l.url)}">
                      ${Icons.externalLink} ${this._escape(l.type || 'Doc')}: ${this._escape(l.title || l.name)}
                    </a>
                  `).join('')}
                </span>
              ` : ''}
            </div>
          </div>

          <!-- Mission Switcher Dropdown (Updates URL directly) -->
          <div style="display: flex; gap: 8px; align-items: center;">
            <label for="projectSelectDropdown" class="sub" style="font-size: 12px; font-weight: 500;">Mission:</label>
            <select id="projectSelectDropdown" class="in" style="font-size: 13px; font-weight: 600; height: 34px; padding: 4px 10px; border-radius: var(--r-sm); min-width: 250px; cursor: pointer; background: var(--card, #161f30); color: var(--foreground, #f0f4fc); border: 1px solid var(--border);">
              ${allMissions.map(m => `
                <option value="${this._escape(m.id)}" style="background: var(--card, #161f30); color: var(--foreground, #f0f4fc);" ${currentId.toLowerCase() === (m.id || '').toLowerCase() ? 'selected' : ''}>
                  ${m.archived || m.status === 'archived' ? '[Archived] ' : ''}${this._escape(m.name || m.id)}
                </option>
              `).join('')}
            </select>
          </div>
        </div>

        <!-- 3.3 Meeting Stream (Always visible, default content) -->
        <div class="stream-container">
          
          <!-- Lane 1: Up next: prep (<=48h) -->
          <div class="stream-lane">
            <div class="lane-header">
              <span>Up next: prep (≤48h)</span>
              <span class="badge ${prepMeetings.length > 0 ? 'pink' : ''}">${prepMeetings.length}</span>
            </div>
            ${prepMeetings.length === 0 ? `
              <div class="empty-lane">Nothing in the next 48h for this mission</div>
            ` : `
              <div class="lane-cards">
                ${prepMeetings.map(m => this._renderPrepCard(m, summary, inboxStatus)).join('')}
              </div>
            `}
          </div>

          <!-- Lane 2: Just happened: fold (amber) -->
          <div class="stream-lane" style="border-color: ${foldMeetings.length > 0 ? 'oklch(0.78 0.16 75 / 45%)' : 'var(--border)'};">
            <div class="lane-header" style="color: ${foldMeetings.length > 0 ? 'oklch(0.85 0.16 75)' : 'var(--muted-foreground)'};">
              <span>Just happened: fold</span>
              <span class="badge ${foldMeetings.length > 0 ? 'amber' : 'ok'}">${foldMeetings.length}</span>
            </div>
            ${foldMeetings.length === 0 ? `
              <div class="empty-lane" style="border-left: 3px solid var(--ok); color: var(--ok);">All minutes folded</div>
            ` : `
              <div class="lane-cards">
                ${foldMeetings.map(m => this._renderFoldCard(m, inboxStatus)).join('')}
              </div>
            `}
          </div>

          <!-- Lane 3: Folded (collapsed 1-line strip, expandable) -->
          ${foldedMeetings.length > 0 ? `
            <div class="folded-summary-strip" id="toggleFoldedStripBtn" title="Click to ${this.isFoldedOpen ? 'collapse' : 'expand'} folded meetings">
              <span style="display: inline-flex; align-items: center; gap: 4px; font-weight: 600;">${Icons.check} ${foldedMeetings.length} folded meeting${foldedMeetings.length !== 1 ? 's' : ''}</span>
              <span style="font-size: 11.5px; opacity: 0.85; display: inline-flex; align-items: center; gap: 4px;">
                ${this.isFoldedOpen ? `${Icons.chevronUp} Click to collapse` : `${Icons.chevronDown} Click to show folded meetings`}
              </span>
            </div>
            ${this.isFoldedOpen ? `
              <div class="lane-cards" style="margin-top: 8px;">
                ${foldedMeetings.map(m => `
                  <div class="meeting-card" data-event-id="${this._escape(m.id)}" style="opacity: 0.85;">
                    <div class="meeting-card-head">
                      <div>
                        <span class="meeting-card-time">${this._escape(m.date)} ${this._escape(m.start)}</span>
                        <span class="meeting-card-title">${this._escape(m.title)}</span>
                      </div>
                      <div style="display: flex; align-items: center; gap: 6px;">
                        <span class="badge ok" style="font-size: 10px;">Folded in notes</span>
                        <button class="btn-delete-meeting" data-delete-event="${this._escape(m.id)}" title="Remove meeting from dashboard" aria-label="Delete meeting">${Icons.trash}</button>
                      </div>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          ` : ''}

          <!-- Hidden older meetings notice -->
          ${lanes.hidden.length > 0 ? `
            <div class="sub" style="font-size: 11px; margin-top: 4px; color: var(--muted-foreground);">
              ${lanes.hidden.length} older meeting${lanes.hidden.length !== 1 ? 's' : ''} without minutes (archived)
            </div>
          ` : ''}
        </div>

        <!-- 3.4 Knowledge Tabs (below the stream, collapsed to tab bar by default) -->
        <div class="tabs" style="margin-top: 12px; margin-bottom: 0;">
          <button data-cockpit-tab="workstreams" class="${this.currentSubTab === 'workstreams' ? 'on' : ''}">
            Workstreams (${workstreams.length})
          </button>
          <button data-cockpit-tab="decisions" class="${this.currentSubTab === 'decisions' ? 'on' : ''}">
            Decisions (${decisions.length})
          </button>
          <button data-cockpit-tab="actions" class="${this.currentSubTab === 'actions' ? 'on' : ''}">
            Actions (${data.openActionsCount} Open)
          </button>
          <button data-cockpit-tab="contacts" class="${this.currentSubTab === 'contacts' ? 'on' : ''}">
            Contacts (${contacts.length})
          </button>
          <button data-cockpit-tab="decks" class="${(this.currentSubTab === 'decks' || this.currentSubTab === 'docs') ? 'on' : ''}">
            Decks &amp; Docs (${links.length})
          </button>
          <button data-cockpit-tab="brief" class="${this.currentSubTab === 'brief' ? 'on' : ''}">
            Brief
          </button>
        </div>

        <!-- Tab Body (Only rendered when a tab is selected) -->
        ${this.currentSubTab ? `
          <div id="cockpitTabContent" style="background: var(--card); border: 1px solid var(--border); border-radius: var(--r-md); padding: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--border);">
              <div style="display: flex; align-items: baseline; gap: 8px;">
                <span class="label" style="margin: 0; text-transform: uppercase;">Knowledge View</span>
                <span style="font-weight: 600; font-size: 14px; text-transform: capitalize;">${this._escape(this.currentSubTab)}</span>
              </div>
              <button class="btn sm" data-close-cockpit-tab style="display: flex; align-items: center; gap: 4px; cursor: pointer;" title="Close knowledge tab and return to meeting stream">
                ${Icons.x}
                <span>Close tab</span>
              </button>
            </div>
            ${this._renderTabBody(summary, data)}
          </div>
        ` : ''}

      </div>
    `;

      this._bindEvents(data);
      this._renderedProjectId = currentId;
    } catch (renderErr) {
      console.error(`[ProjectsView] Error rendering cockpit for ${currentId}:`, renderErr);
      this.container.innerHTML = `
        <div style="padding: 24px; background: color-mix(in oklab, var(--danger, #ef4444) 10%, var(--card)); border: 1px solid var(--danger, #ef4444); border-radius: var(--r-md); margin: 16px;">
          <div style="display: flex; align-items: center; gap: 8px; font-weight: 700; color: var(--danger, #ef4444); margin-bottom: 8px;">
            ${Icons.alertCircle || ''} Mission Cockpit Render Error
          </div>
          <div style="font-size: 13px; color: var(--foreground); margin-bottom: 12px;">
            Failed to render mission cockpit for <b>${this._escape(currentId)}</b>: ${this._escape(renderErr.message || String(renderErr))}
          </div>
          <button class="btn sm" onclick="window.location.reload()" style="cursor: pointer;">Retry Reload</button>
        </div>
      `;
    }
  }

  _renderPrepCard(meeting, summary, inboxStatus) {
    // Match workstream
    const titleLower = (meeting.title || '').toLowerCase();
    const ws = (summary.workstreams || []).find(w => 
      titleLower.includes((w.badge || '').toLowerCase()) ||
      titleLower.includes((w.title || '').toLowerCase()) ||
      titleLower.includes((w.id || '').toLowerCase())
    );

    // Collect 3 open points / actions from notes (prioritaire first)
    const allActions = summary.actions || summary.actionMatrix || [];
    const openActs = allActions.filter(a => !a.done);
    
    // Sort blocking / prioritaire first
    openActs.sort((a, b) => {
      const aPrio = (a.deadline || '').toLowerCase().includes('prioritaire') || (a.text || '').toLowerCase().includes('prioritaire');
      const bPrio = (b.deadline || '').toLowerCase().includes('prioritaire') || (b.text || '').toLowerCase().includes('prioritaire');
      if (aPrio && !bPrio) return -1;
      if (!aPrio && bPrio) return 1;
      return 0;
    });

    const displayPoints = openActs.slice(0, 3);

    // Prep dots: 1: agenda, 2: last minutes folded, 3: actions reviewed
    const dot1 = Boolean(meeting.notes && meeting.notes.trim().length > 0);
    const dot2 = inboxStatus.pendingCount === 0;
    const dot3 = openActs.length === 0;

    return `
      <div class="meeting-card" data-event-id="${this._escape(meeting.id)}">
        <div class="meeting-card-head">
          <div style="display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap;">
            <span class="meeting-card-time">${this._escape(meeting.date)} · ${this._escape(meeting.start)} - ${this._escape(meeting.end)}</span>
            <span class="meeting-card-title">${this._escape(meeting.title)}</span>
            ${ws ? `<span class="badge info" style="font-size: 10px;">${this._escape(ws.badge || ws.title)}</span>` : ''}
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <div class="prep-dots" title="Prep Checklist: (1) Agenda drafted, (2) Previous folded, (3) Actions clear">
              <span class="prep-dot ${dot1 ? 'ok' : ''}"></span>
              <span class="prep-dot ${dot2 ? 'ok' : ''}"></span>
              <span class="prep-dot ${dot3 ? 'ok' : ''}"></span>
            </div>
            <button class="btn-delete-meeting" data-delete-event="${this._escape(meeting.id)}" title="Remove meeting from dashboard" aria-label="Delete meeting">${Icons.trash}</button>
          </div>
        </div>

        ${displayPoints.length > 0 ? `
          <ul class="meeting-card-points">
            ${displayPoints.map(p => `
              <li>
                <b style="font-family: var(--font-mono); color: var(--pink-600);">${this._escape(p.id)}:</b>
                ${this._escape(p.text || p.description)}
                ${p.owner ? `<span class="sub" style="font-size: 10.5px;">(${this._escape(p.owner)})</span>` : ''}
              </li>
            `).join('')}
          </ul>
        ` : `
          <div class="sub" style="font-size: 11px; margin-top: 2px;">No blocking actions pending for this stream.</div>
        `}
      </div>
    `;
  }

  _renderFoldCard(meeting, inboxStatus) {
    // Per-meeting state is computed in store.getMissionHubData (inbox files are objects, not strings)
    const hasInboxFile = meeting.inboxState
      ? meeting.inboxState === 'pending'
      : this.store.meetingInboxState(meeting.id, inboxStatus) === 'pending';

    return `
      <div class="meeting-card fold-card" data-event-id="${this._escape(meeting.id)}">
        <div class="meeting-card-head">
          <div>
            <span class="meeting-card-time">${this._escape(meeting.date)} · ${this._escape(meeting.start)} - ${this._escape(meeting.end)}</span>
            <span class="meeting-card-title">${this._escape(meeting.title)}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            ${hasInboxFile ? `
              <div class="fold-state-pill inbox" style="display: inline-flex; align-items: center; gap: 4px;">${Icons.clock} In inbox, waiting to fold</div>
            ` : `
              <div class="fold-state-pill empty" style="display: inline-flex; align-items: center; gap: 4px;">${Icons.alertCircle} No minutes yet · Drop or paste</div>
            `}
            <button class="btn-delete-meeting" data-delete-event="${this._escape(meeting.id)}" title="Remove meeting from dashboard" aria-label="Delete meeting">${Icons.trash}</button>
          </div>
        </div>
      </div>
    `;
  }

  _renderTabBody(summary, data) {
    if (this.currentSubTab === 'workstreams') {
      const wsList = summary.workstreams || [];
      return `
        <div style="display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));">
          ${wsList.length > 0 ? wsList.map(w => `
            <div class="card" style="padding: 14px; display: flex; flex-direction: column; gap: 8px;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div>
                  <span class="badge info" style="font-size: 10px;">${this._escape(w.badge || 'Workstream')}</span>
                  <h3 style="font: 600 15px/1.3 var(--font-sans); margin: 4px 0 2px 0;">${this._escape(w.title)}</h3>
                </div>
                <span class="badge" style="font-size: 11px;">
                  ${w.openPointsCount || 0} open points
                </span>
              </div>
              <div class="sub" style="font-size: 12px; color: var(--foreground);">${this._escape(w.summary)}</div>
              ${(w.keyRules && w.keyRules.length > 0) ? `
                <div style="margin-top: 4px; padding-top: 6px; border-top: 1px solid var(--border);">
                  <div style="font-size: 11px; font-weight: 600; text-transform: uppercase; color: var(--muted-foreground); margin-bottom: 4px;">
                    Key Rules &amp; Directives:
                  </div>
                  <ul style="margin: 0; padding-left: 16px; font-size: 11.5px; color: var(--muted-foreground); display: grid; gap: 3px;">
                    ${w.keyRules.map(r => `<li>${this._escape(r)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}
              <div style="margin-top: auto; padding-top: 6px; font-size: 11px; color: var(--muted-foreground);">
                Source note: <span style="font-family: var(--font-mono);">${this._escape(w.filename || '')}</span>
              </div>
            </div>
          `).join('') : '<div class="sub">No strategic workstream notes found for this mission.</div>'}
        </div>
      `;
    }

    if (this.currentSubTab === 'decisions') {
      const decList = summary.decisionRegister || summary.decisions || [];
      return `
        <div style="display: flex; flex-direction: column; gap: 10px;">
          <div class="sub" style="font-size: 12px; margin-bottom: 4px;">
            Cumulative decision register across mission notes (${decList.length} total, newest first).
          </div>
          <div style="display: grid; gap: 8px;">
            ${decList.length > 0 ? decList.map(d => `
              <div class="card" style="padding: 10px 12px; display: flex; flex-direction: column; gap: 4px;">
                <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px;">
                  <span style="font-family: var(--font-mono); font-size: 11.5px; font-weight: 600; color: var(--ok);">${this._escape(d.date || 'Validated')}</span>
                  ${d.noteTitle ? `<span class="badge" style="font-size: 10px;">${this._escape(d.noteTitle)}</span>` : ''}
                </div>
                <div style="font-size: 13px; font-weight: 500; color: var(--foreground);">${this._escape(d.statement || d.decision)}</div>
                ${d.source ? `<div class="sub" style="font-size: 11px;">Source / Context: ${this._escape(d.source)}</div>` : ''}
              </div>
            `).join('') : '<div class="sub">No validated decisions in notes yet.</div>'}
          </div>
        </div>
      `;
    }

    if (this.currentSubTab === 'actions') {
      const rawActions = summary.actions || summary.actionMatrix || [];
      const uniqueOwners = Array.from(new Set(
        rawActions.map(a => (a.owner || '').trim()).filter(Boolean)
      )).sort((a, b) => a.localeCompare(b));

      let actList = rawActions;
      if (this.actionStatusFilter === 'open') {
        const openOnly = actList.filter(a => !a.done);
        actList = openOnly.length > 0 ? openOnly : actList;
      } else if (this.actionStatusFilter === 'done') {
        actList = actList.filter(a => a.done);
      }
      if (this.actionOwnerFilter === 'me') {
        actList = actList.filter(a => {
          const o = (a.owner || '').toLowerCase();
          return o === 'me' || o.includes('ayrton') || o.includes('andré') || o.includes('andre');
        });
      } else if (this.actionOwnerFilter && this.actionOwnerFilter !== 'all') {
        actList = actList.filter(a => (a.owner || '').toLowerCase() === this.actionOwnerFilter.toLowerCase());
      }

      return `
        <div style="display: flex; flex-direction: column; gap: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
            <div class="sub" style="font-size: 12px;">
              Read-only view from <span style="font-family: var(--font-mono);">Actions.md</span> (single source of truth).
            </div>
            <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
              <select id="missionActionOwnerSelect" style="padding: 4px 8px; font-size: 11.5px; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--background); color: var(--foreground); cursor: pointer;">
                <option value="all" ${this.actionOwnerFilter === 'all' ? 'selected' : ''}>All Owners</option>
                <option value="me" ${this.actionOwnerFilter === 'me' ? 'selected' : ''}>Assigned to Me</option>
                ${uniqueOwners.map(o => `<option value="${this._escape(o)}" ${this.actionOwnerFilter.toLowerCase() === o.toLowerCase() ? 'selected' : ''}>${this._escape(o)}</option>`).join('')}
              </select>
              <div style="display: flex; gap: 4px;">
                <button class="btn sm ${this.actionStatusFilter === 'open' ? 'active' : ''}" data-act-filter="open">Open</button>
                <button class="btn sm ${this.actionStatusFilter === 'done' ? 'active' : ''}" data-act-filter="done">Closed</button>
                <button class="btn sm ${this.actionStatusFilter === 'all' ? 'active' : ''}" data-act-filter="all">All</button>
              </div>
            </div>
          </div>

          <div style="display: grid; gap: 8px;">
            ${actList.length > 0 ? actList.map(a => `
              <div class="card" style="padding: 10px 12px; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;">
                <div style="flex: 1;">
                  <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
                    <span class="badge ${a.done ? 'ok' : 'pink'}" style="font-family: var(--font-mono); font-size: 10.5px; font-weight: 600;">
                      ${this._escape(a.id)}
                    </span>
                    <span style="font-size: 12px; font-weight: 600; color: var(--foreground);">${this._escape(a.owner || 'Unassigned')}</span>
                    ${a.ownerOrg ? `<span class="badge" style="font-size: 10px;">${this._escape(a.ownerOrg)}</span>` : ''}
                    ${a.deadline ? `<span class="sub" style="font-size: 11px;">Due: ${this._escape(a.deadline)}</span>` : ''}
                  </div>
                  <div style="font-size: 13px; color: var(--foreground); line-height: 1.4;">${this._escape(a.text || a.description)}</div>
                </div>
                <div style="display: flex; align-items: center; gap: 4px;">
                  <button class="btn sm" data-copy-action-id="${this._escape(a.id)}" style="font-size: 10.5px; padding: 2px 6px;">
                    Copy ID
                  </button>
                  <button class="btn-icon delete-mission-action-btn" data-action-id="${this._escape(a.id)}" title="Delete action" style="color: var(--destructive, #ef4444); padding: 2px 5px;">
                    ${Icons.trash}
                  </button>
                </div>
              </div>
            `).join('') : '<div class="sub">No matching actions.</div>'}
          </div>
        </div>
      `;
    }

    if (this.currentSubTab === 'contacts') {
      const contactList = summary.contacts || [];
      return `
        <div style="display: flex; flex-direction: column; gap: 10px;">
          <div class="sub" style="font-size: 12px; margin-bottom: 4px;">
            Stakeholders &amp; contacts from <span style="font-family: var(--font-mono);">Contacts.md</span>.
          </div>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 8px;">
            ${contactList.length > 0 ? contactList.map(c => `
              <div class="card" style="padding: 10px 12px; display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <div style="font-size: 13px; font-weight: 600;">${this._escape(c.name)}</div>
                  <div class="sub" style="font-size: 11.5px;">${this._escape(c.role || '')}</div>
                  ${c.email ? `<div class="sub" style="font-size: 11px; font-family: var(--font-mono);">${this._escape(c.email)}</div>` : ''}
                </div>
                <div style="text-align: right;">
                  <span class="badge" style="font-size: 10px;">${this._escape(c.org || 'Stakeholder')}</span>
                </div>
              </div>
            `).join('') : '<div class="sub">No contacts recorded in Contacts.md yet.</div>'}
          </div>
        </div>
      `;
    }

    if (this.currentSubTab === 'decks' || this.currentSubTab === 'docs') {
      const linkList = summary.links || data.mission?.links || data.mission?.docSources || [];
      return `
        <div style="display: flex; flex-direction: column; gap: 12px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
            <div class="sub" style="font-size: 12px;">
              Project decks, specifications, spreadsheets &amp; shared documents stored in <span style="font-family: var(--font-mono);">Links.md</span> (accessible to Antigravity).
            </div>
          </div>

          <!-- Add New Deck / Doc Form -->
          <div class="card" style="padding: 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; background: var(--secondary);">
            <select id="newMissionLinkType" class="in sm" style="width: 100px; height: 32px; font-size: 12px; background: var(--card); color: var(--foreground); border: 1px solid var(--border); border-radius: var(--r-sm); padding: 0 8px;">
              <option value="Deck">Deck</option>
              <option value="Doc">Doc</option>
              <option value="Sheet">Sheet</option>
              <option value="Repo">Repo</option>
            </select>
            <input id="newMissionLinkTitle" type="text" class="in sm" placeholder="Title (e.g. DIP - MDM - Master deck Asset)" style="flex: 1; min-width: 180px; height: 32px; font-size: 12px; padding: 0 10px;" />
            <input id="newMissionLinkUrl" type="url" class="in sm" placeholder="https://docs.google.com/presentation/d/..." style="flex: 2; min-width: 240px; height: 32px; font-size: 12px; padding: 0 10px;" />
            <input id="newMissionLinkNotes" type="text" class="in sm" placeholder="Short note / context (optional)" style="flex: 1; min-width: 160px; height: 32px; font-size: 12px; padding: 0 10px;" />
            <button id="addMissionLinkBtn" class="btn sm" style="height: 32px; padding: 0 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; cursor: pointer;">
              ${Icons.plus} <span>Add Link</span>
            </button>
          </div>

          <div style="display: grid; gap: 8px;">
            ${linkList.length > 0 ? linkList.map(l => `
              <div class="card" style="padding: 12px 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 240px;">
                  <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
                    <span class="badge info" style="font-size: 10.5px; font-weight: 600;">${this._escape(l.type || 'Doc')}</span>
                    ${l.id ? `<span style="font-family: var(--font-mono); font-size: 11px; color: var(--muted-foreground);">${this._escape(l.id)}</span>` : ''}
                    <a href="${this._escape(l.url)}" target="_blank" rel="noopener" style="font-size: 14px; font-weight: 600; color: var(--foreground); text-decoration: none; display: inline-flex; align-items: center; gap: 5px;">
                      <span>${this._escape(l.title || l.name || l.url)}</span>
                      ${Icons.externalLink}
                    </a>
                    ${l.date ? `<span class="sub" style="font-size: 11px;">${this._escape(l.date)}</span>` : ''}
                  </div>
                  ${l.notes ? `<div class="sub" style="font-size: 12px; color: var(--muted-foreground); margin-bottom: 3px;">${this._escape(l.notes)}</div>` : ''}
                  <div style="font-family: var(--font-mono); font-size: 11px; color: var(--muted-foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 680px;">
                    ${this._escape(l.url)}
                  </div>
                </div>
                <div style="display: flex; align-items: center; gap: 6px;">
                  <a href="${this._escape(l.url)}" target="_blank" rel="noopener" class="btn sm" style="text-decoration: none; display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px;">
                    ${Icons.externalLink} <span>Open</span>
                  </a>
                  <button class="btn sm" data-sync-link-url="${this._escape(l.url)}" title="Fetch &amp; cache latest text content for Antigravity" style="display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; cursor: pointer;">
                    ${Icons.refreshCw} <span>Sync Content</span>
                  </button>
                  <button class="btn-icon" data-delete-link="${this._escape(l.id || l.url)}" title="Remove link from Links.md" style="color: var(--destructive, #ef4444); padding: 4px; cursor: pointer;">
                    ${Icons.trash}
                  </button>
                </div>
              </div>
            `).join('') : '<div class="sub">No decks or docs linked for this mission yet. Use the form above to add a Google Slides deck, Google Doc, or repository link.</div>'}
          </div>
        </div>
      `;
    }

    if (this.currentSubTab === 'brief') {
      return `
        <div class="card" style="padding: 16px; display: flex; flex-direction: column; gap: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 8px;">
            <div class="label" style="margin: 0;">Agent Brief &amp; Mission Directives</div>
            <span class="sub" style="font-size: 11px;">Agent brief.md (Read-only)</span>
          </div>
          <div style="font-size: 12.5px; line-height: 1.5; color: var(--foreground); white-space: pre-wrap;">
Mission System of Record:
Every decision, workstream parameter, and open action for this mission is stored directly in durable markdown notes inside the mission repository folder.

Iron Rules:
1. Notes are the single source of truth.
2. Meeting Hub captures raw minutes to _inbox/.
3. Folding folds inbox files into mission notes according to Missions/_fold.md.
4. UI never stores knowledge in browser localStorage or IndexedDB.
          </div>
        </div>
      `;
    }

    return '';
  }

  _bindEvents(data) {
    // 1. Mission switcher dropdown
    const projDropdown = this.container.querySelector('#projectSelectDropdown');
    if (projDropdown) {
      projDropdown.addEventListener('change', (e) => {
        const nextId = e.target.value;
        window.location.hash = '#/p/' + encodeURIComponent(nextId);
      });
    }

    // 2. Delete meeting button on cards
    this.container.querySelectorAll('[data-delete-event]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const eventId = btn.dataset.deleteEvent;
        if (!eventId) return;
        if (typeof window !== 'undefined' && typeof window.__deleteMeetingWithUndo === 'function') {
          await window.__deleteMeetingWithUndo(eventId);
        } else {
          await this.store.deleteEvent(eventId);
          await this.render();
        }
      });
    });

    // 3. Meeting card clicks -> selects meeting & opens drawer
    this.container.querySelectorAll('[data-event-id]').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-delete-event]')) return;
        const eventId = card.dataset.eventId;
        if (eventId && this.onSelectMeeting) {
          this.onSelectMeeting(eventId);
        }
      });
    });

    // 3b. Drag & Drop on Fold Cards (Phase 5)
    this.container.querySelectorAll('.fold-card[data-event-id]').forEach(card => {
      const eventId = card.dataset.eventId;
      const currentPid = this.currentProjectId;

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.style.borderColor = 'var(--pink-600)';
        card.style.background = 'oklch(0.25 0.05 300 / 30%)';
      });

      card.addEventListener('dragleave', (e) => {
        e.preventDefault();
        card.style.borderColor = '';
        card.style.background = '';
      });

      card.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.style.borderColor = '';
        card.style.background = '';
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          const file = e.dataTransfer.files[0];
          try {
            const text = await file.text();
            await this.store.sendMinutesToInbox(eventId, currentPid, {
              text,
              title: file.name,
              source: 'drag_and_drop'
            });
            if (typeof window !== 'undefined' && typeof window.showHubToast === 'function') {
              window.showHubToast(`Captured ${file.name} to inbox`);
            }
            await this.render();
          } catch (err) {
            console.error('[ProjectsView] Drop error:', err);
            if (typeof window !== 'undefined' && typeof window.showHubToast === 'function') {
              window.showHubToast(`Capture failed: ${err.message}`);
            }
          }
        }
      });
    });

    // 3. Folded summary strip toggle
    this.container.querySelector('#toggleFoldedStripBtn')?.addEventListener('click', () => {
      this.isFoldedOpen = !this.isFoldedOpen;
      this.render();
    });

    // 4. Knowledge tabs click
    this.container.querySelectorAll('[data-cockpit-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.cockpitTab;
        if (this.currentSubTab === tab) {
          // Toggle close
          this.currentSubTab = null;
          window.location.hash = '#/p/' + encodeURIComponent(this.currentProjectId);
        } else {
          this.currentSubTab = tab;
          window.location.hash = '#/p/' + encodeURIComponent(this.currentProjectId) + '/' + encodeURIComponent(tab);
        }
      });
    });

    // 4b. Close tab button inside tab content
    this.container.querySelectorAll('[data-close-cockpit-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.currentSubTab = null;
        window.location.hash = '#/p/' + encodeURIComponent(this.currentProjectId);
      });
    });

    // 5. Actions filters
    this.container.querySelectorAll('[data-act-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.actionStatusFilter = btn.dataset.actFilter;
        this.render();
      });
    });

    const missionOwnerSelect = this.container.querySelector('#missionActionOwnerSelect');
    if (missionOwnerSelect) {
      missionOwnerSelect.addEventListener('change', (e) => {
        this.actionOwnerFilter = e.target.value;
        this.render();
      });
    }

    // 6. Delete action button
    this.container.querySelectorAll('.delete-mission-action-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const actionId = btn.dataset.actionId;
        if (!confirm(`Are you sure you want to delete action "${actionId}" from Actions.md?`)) {
          return;
        }
        btn.disabled = true;
        try {
          await this.store.deleteAction(actionId, this.currentProjectId);
          await this.render();
        } catch (err) {
          console.error('[ProjectsView] Failed to delete action:', err);
          alert(`Failed to delete action: ${err.message || err}`);
          btn.disabled = false;
        }
      });
    });

    // 7. Copy Action ID button
    this.container.querySelectorAll('[data-copy-action-id]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const actId = btn.dataset.copyActionId;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(actId);
        }
        const orig = btn.innerHTML;
        btn.innerHTML = `<span style="display: inline-flex; align-items: center; gap: 4px;">${Icons.check} Copied</span>`;
        alert(`Copied action ID "${actId}" to clipboard.\nEdit Actions.md directly in your editor to modify (notes are the single source of truth).`);
        setTimeout(() => { btn.innerHTML = orig; }, 1200);
      });
    });

    // 8. Add Mission Link (Decks & Docs tab)
    const addLinkBtn = this.container.querySelector('#addMissionLinkBtn');
    if (addLinkBtn) {
      addLinkBtn.addEventListener('click', async () => {
        const typeEl = this.container.querySelector('#newMissionLinkType');
        const titleEl = this.container.querySelector('#newMissionLinkTitle');
        const urlEl = this.container.querySelector('#newMissionLinkUrl');
        const notesEl = this.container.querySelector('#newMissionLinkNotes');
        const url = (urlEl?.value || '').trim();
        if (!url) {
          alert('Enter a valid URL (Google Slides, Google Docs, etc.).');
          return;
        }
        addLinkBtn.disabled = true;
        try {
          await this.store.addMissionLink(this.currentProjectId, {
            type: typeEl?.value || 'Deck',
            title: (titleEl?.value || '').trim(),
            url,
            notes: (notesEl?.value || '').trim()
          });
          if (typeof window !== 'undefined' && typeof window.showHubToast === 'function') {
            window.showHubToast('Saved link to mission Links.md');
          }
          await this.render();
        } catch (err) {
          alert(`Could not save link: ${err.message || err}`);
          addLinkBtn.disabled = false;
        }
      });
    }

    // 9. Sync Deck/Doc Content button
    this.container.querySelectorAll('[data-sync-link-url]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const url = btn.dataset.syncLinkUrl;
        if (!url) return;
        btn.disabled = true;
        const origHtml = btn.innerHTML;
        btn.innerHTML = `${Icons.refreshCw} <span>Syncing...</span>`;
        try {
          const res = await this.store.fetchGoogleDoc(url);
          if (typeof window !== 'undefined' && typeof window.showHubToast === 'function') {
            window.showHubToast(`Synced "${res.title || 'document'}" (${(res.text || '').length} chars cached)`);
          }
        } catch (err) {
          alert(`Sync notice: ${err.message || err}`);
        } finally {
          btn.disabled = false;
          btn.innerHTML = origHtml;
        }
      });
    });

    // 10. Delete Mission Link button
    this.container.querySelectorAll('[data-delete-link]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const target = btn.dataset.deleteLink;
        if (!target || !confirm('Remove this link from Links.md?')) return;
        btn.disabled = true;
        try {
          await this.store.deleteMissionLink(this.currentProjectId, target);
          await this.render();
        } catch (err) {
          alert(`Failed to remove link: ${err.message || err}`);
          btn.disabled = false;
        }
      });
    });
  }

  _escape(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }
}
