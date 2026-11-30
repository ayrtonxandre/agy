/**
 * Event Model & Normalization
 * 
 * Maps raw multi-calendar events (Google, Outlook ICS, iCloud, ATHX) into
 * the clean, standardized Meeting Hub domain model.
 */

import { CALENDAR_COLOR_TAGS } from './mission_matcher.js';
export { CALENDAR_COLOR_TAGS };

export class EventModel {
  static isDeletedOrDeclined(raw, deletedIdsSet = null) {
    if (!raw || typeof raw !== 'object') return true;
    const id = String(raw.id || '');
    if (deletedIdsSet && id && deletedIdsSet.has(id)) {
      return true;
    }
    const status = String(raw.status || '').toLowerCase();
    if (raw.status === 'cancelled' || raw.status === 'canceled' || raw.status === 'declined') {
      return true;
    }
    const rawColorId = raw.colorId !== undefined && raw.colorId !== null ? String(raw.colorId) : (raw.color_id !== undefined && raw.color_id !== null ? String(raw.color_id) : '');
    const rawColorTag = String(raw.colorTag || (rawColorId && CALENDAR_COLOR_TAGS[rawColorId]) || '');
    const rawDate = String(raw.date || (typeof raw.start === 'string' && raw.start.includes('T') ? raw.start.slice(0, 10) : '') || '');
    if ((rawColorId === '7' || rawColorTag === '[MAIN MISSION]') && rawDate && rawDate < '2026-11-26' && !raw.projectId && !raw.missionId) {
      return true;
    }
    const summary = String(raw.summary || raw.title || '').trim().toLowerCase();
    if (
      summary.startsWith('canceled:') ||
      summary.startsWith('cancelled:') ||
      summary.startsWith('annulé:') ||
      summary.startsWith('annulé :')
    ) {
      return true;
    }
    if (Array.isArray(raw.attendees)) {
      for (const att of raw.attendees) {
        if (att && typeof att === 'object') {
          const isSelf = Boolean(att.self) || String(att.email || '').toLowerCase().includes('ayrton.andre');
          const attStatus = String(att.status || att.responseStatus || '').toLowerCase();
          if (isSelf && attStatus === 'declined') {
            return true;
          }
        }
      }
    }
    return false;
  }

  static normalize(raw) {
    let id = raw.id || '';
    const recurrenceId = raw.recurrenceId || raw.recurrence_id || raw.recurrence || (raw.originalStartTime && (raw.originalStartTime.dateTime || raw.originalStartTime.date)) || '';
    if (recurrenceId) {
      const cleanRecurrence = String(recurrenceId).replace(/[^a-zA-Z0-9]/g, '');
      if (cleanRecurrence && !id.includes(cleanRecurrence)) {
        id = `${id}_${cleanRecurrence}`;
      }
    }
    const summary = (raw.summary || raw.title || '(Untitled)').trim();
    const source = raw.source || '';
    const desc = raw.description || '';
    const location = raw.location || '';
    const isAllDay = Boolean(raw.isAllDay || raw.is_all_day);

    // Extract start and end times
    let date = raw.date || '';
    let start = raw.start || raw.startTime || '00:00';
    let end = raw.end || raw.endTime || '00:00';

    if (typeof start === 'string' && start.includes('T')) {
      date = start.slice(0, 10);
      start = start.slice(11, 16);
    }
    if (typeof end === 'string' && end.includes('T')) {
      end = end.slice(11, 16);
    }

    const durationMin = raw.durationMin !== undefined ? raw.durationMin : EventModel.calculateDuration(start, end);
    const colorId = raw.colorId !== undefined && raw.colorId !== null
      ? String(raw.colorId)
      : (raw.color_id !== undefined && raw.color_id !== null ? String(raw.color_id) : '');
    const colorTag = raw.colorTag || (colorId && CALENDAR_COLOR_TAGS[colorId]) || '';

    const detected = EventModel.detectStreamAndClient(summary, source, desc, location, raw.attendees, raw.organizer, colorId, colorTag);
    const stream = (detected.client === 'Artefact' && !colorId && !colorTag && raw.stream) ? raw.stream : detected.stream;
    const client = (detected.client === 'Artefact' && !colorId && !colorTag && raw.client) ? raw.client : detected.client;
    const isTraining = detected.isTraining;
    const series = raw.series || EventModel.extractSeriesId(id, summary);
    const tags = Array.isArray(raw.tags) ? [...raw.tags] : EventModel.extractTags(`${summary} ${desc}`);
    if (colorTag) {
      if (!tags.includes(colorTag)) tags.push(colorTag);
      const cleanTag = colorTag.replace(/[\[\]]/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      if (cleanTag && !tags.includes(cleanTag)) tags.push(cleanTag);
    }
    const attendees = Array.isArray(raw.attendees) ? EventModel.formatAttendees(raw.attendees) : [];
    const videoUrl = raw.videoUrl || raw.video_link || raw.videoLink || '';
    const link = raw.link || EventModel.detectVideoPlatform(videoUrl);
    const docMatch = (desc + ' ' + (Array.isArray(raw.attachments) ? raw.attachments.map(a => a.fileUrl || '').join(' ') : '')).match(/https:\/\/docs\.google\.com\/document\/d\/[a-zA-Z0-9_-]+/);
    const googleDocUrl = raw.googleDocUrl || (docMatch ? docMatch[0] : '');

    return {
      id,
      date,
      start,
      end,
      durationMin,
      title: summary,
      stream,
      client,
      series,
      attendees,
      tags,
      link,
      videoUrl,
      googleDocUrl,
      isAllDay,
      isTraining,
      isCustom: Boolean(raw.isCustom || String(id).startsWith('custom-') || String(id).startsWith('evt-')),
      status: raw.status || 'confirmed',
      location,
      description: desc,
      source,
      colorId,
      colorTag,
      projectId: raw.projectId || raw.missionId || undefined,
      isFolded: Boolean(raw.isFolded || raw.folded)
    };
  }

  static calculateDuration(start, end) {
    try {
      const [sh, sm] = start.split(':').map(Number);
      const [eh, em] = end.split(':').map(Number);
      let diff = (eh * 60 + em) - (sh * 60 + sm);
      if (diff < 0) diff += 1440;
      return diff;
    } catch {
      return 0;
    }
  }

  static detectStreamAndClient(summary, source, desc, location, attendees = [], organizer = {}, colorId = '', colorTag = '') {
    const cId = String(colorId || '');
    const cTag = String(colorTag || (cId && CALENDAR_COLOR_TAGS[cId]) || '');

    // Calendar Color Tag has explicit precedence when set
    if (cId === '8' || cTag === 'Me-time') {
      return { stream: 'life', client: 'ATHX', isTraining: true };
    }
    if (cId === '7' || cTag === '[MAIN MISSION]') {
      return { stream: 'work', client: 'ENGIE', isTraining: false };
    }
    if (cId === '2' || cId === '10' || cTag === '[COUNSELING/HR]') {
      return { stream: 'work', client: 'Counseling', isTraining: false };
    }
    if (cId === '5' || cTag === '[HEALTHCARE]') {
      return { stream: 'work', client: 'Healthcare', isTraining: false };
    }
    if (cId === '4' || cId === '11' || cTag === '[PRIDEFACT]') {
      return { stream: 'work', client: 'PrideFact', isTraining: false };
    }
    if (cId === '6' || cTag === 'Team Work' || cTag === '[GE]') {
      return { stream: 'work', client: 'GE Enterprise', isTraining: false };
    }
    if (cId === '3' || cId === '1' || cId === '9' || cTag === '[ARTEFACT INTERNAL]') {
      return { stream: 'work', client: 'Artefact Internal', isTraining: false };
    }

    const orgEmail = (organizer && organizer.email) || '';
    const attEmails = Array.isArray(attendees) ? attendees.map(a => (typeof a === 'string' ? a : a.email || '')).join(' ') : '';
    const corpus = `${summary} ${source} ${desc} ${location} ${orgEmail} ${attEmails}`.toLowerCase();

    if (corpus.includes('athx') || corpus.includes('training') || corpus.includes('wod') || corpus.includes('crossfit')) {
      return { stream: 'life', client: 'ATHX', isTraining: true };
    }
    if (corpus.includes('engie') || corpus.includes('dip mdm') || corpus.includes('mdm asset')) {
      return { stream: 'work', client: 'ENGIE', isTraining: false };
    }
    if (corpus.includes('cma') || corpus.includes('cma cgm') || corpus.includes('maia') || corpus.includes('ceva') || corpus.includes('icap')) {
      return { stream: 'work', client: 'CMA CGM', isTraining: false };
    }
    if (corpus.includes('clariane') || corpus.includes('inicea') || corpus.includes('estela') || corpus.includes('@clariane.fr') ||
        corpus.includes('hdj') || corpus.includes('netsoins') || corpus.includes('molécules onéreuses') || corpus.includes('molecules onereuses') ||
        corpus.includes('care dispensing') || corpus.includes('updates mo') || corpus.includes('questions mo') || corpus.includes('[invoicing]')) {
      return { stream: 'work', client: 'Clariane', isTraining: false };
    }
    if (corpus.includes('personal') || corpus.includes('ma vie') || corpus.includes('icloud')) {
      return { stream: 'life', client: 'Personal', isTraining: false };
    }
    return { stream: 'work', client: 'Artefact', isTraining: false };
  }

  static extractSeriesId(id, summary) {
    // Google Calendar & ICS recurrence format: <base_id>_<timestamp>
    const match = id.match(/^(.*)_(\d{8}(?:T\d{4,6}Z?)?)$/);
    if (match) {
      return match[1];
    }
    // Clean recurring summary as fallback series key
    const clean = summary
      .replace(/\[.*?\]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .toLowerCase()
      .replace(/^-+|-+$/g, '');
    return clean ? `series-${clean}` : `series-${id}`;
  }

  static extractTags(text) {
    const tags = new Set();
    const lower = text.toLowerCase();
    const keywords = [
      'f360', 'invoicing', 'hdj', 'anomalies', 'netsoins', 'palantir',
      'crossfit', 'wod', 'run', 'planning', 'staffing', 'eom', 'knowledge',
      'roadmap', 'data-quality', 'training', 'sprint'
    ];
    for (const kw of keywords) {
      if (lower.includes(kw)) tags.add(kw);
    }
    // Bracketed tokens e.g. [INVOICING], [PLANNING HDJ]
    const brackets = text.match(/\[(.*?)\]/g) || [];
    for (const b of brackets) {
      const clean = b.slice(1, -1).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      if (clean && clean.length > 2) tags.add(clean);
    }
    return Array.from(tags).sort();
  }

  static formatAttendees(attendees) {
    return attendees.map(a => {
      if (typeof a === 'string') return a;
      const name = a.name || (a.email ? a.email.split('@')[0] : '');
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2) {
        return `${parts[0]} ${parts[1][0]}.`;
      }
      return name;
    }).filter(Boolean);
  }

  static detectVideoPlatform(url) {
    if (!url) return '';
    if (url.includes('teams.microsoft.com')) return 'Teams';
    if (url.includes('meet.google.com')) return 'Meet';
    if (url.includes('zoom.us')) return 'Zoom';
    return 'Video';
  }
}
