import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { EventItem, ValidationResult } from '../types';

interface PopupProps {}

const Popup: React.FC<PopupProps> = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ValidationResult | null>(null);
  const [selectedEvents, setSelectedEvents] = useState<Set<number>>(new Set());
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [calendarId, setCalendarId] = useState('primary');
  const [calendars, setCalendars] = useState<Array<{ id: string; summary: string }>>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [extInfo, setExtInfo] = useState<{ id: string; clientId?: string } | null>(null);
  const [processing, setProcessing] = useState(false);
  const runningRef = React.useRef(false);

  useEffect(() => {
    // Run extraction when popup opens
    runExtraction();
  }, []);

  useEffect(() => {
    // Load calendars to trigger OAuth and populate dropdown
    loadCalendars();
    // Read extension info for OAuth troubleshooting
    try {
      const manifest = chrome.runtime.getManifest?.();
      setExtInfo({ id: chrome.runtime.id, clientId: (manifest as any)?.oauth2?.client_id });
    } catch {}
  }, []);

  const loadCalendars = () => {
    setAuthError(null);
    chrome.runtime.sendMessage({ type: 'LIST_CALENDARS' }, (response) => {
      const err = chrome.runtime.lastError;
      if (err || !response) {
        setAuthError(err?.message || 'Failed to load calendars');
        return;
      }
      if (response.ok) {
        const list = response.calendars || [];
        setCalendars(list);
        // Prefer stored defaultCalendar if available
        chrome.storage.sync.get({ defaultCalendar: 'primary' }, (stored) => {
          const preferred = stored?.defaultCalendar;
          if (preferred && list.find((c: any) => c.id === preferred)) {
            setCalendarId(preferred);
          } else if (list.length > 0) {
            setCalendarId(list[0].id);
          }
        });
      } else {
        setAuthError(response.error || 'Failed to load calendars');
      }
    });
  };

  const ensureAuth = () => {
    setAuthError(null);
    chrome.runtime.sendMessage({ type: 'ENSURE_AUTH' }, (response) => {
      const err = chrome.runtime.lastError;
      if (err || !response || !response.ok) {
        setAuthError(response?.error || err?.message || 'Authentication failed');
        return;
      }
      // After successful auth, refresh calendars
      loadCalendars();
    });
  };

  const runExtraction = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      console.log('[Popup] runExtraction start');
      setLoading(true);
      setError(null);

      // Get current tab
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (!tab || tab.id === undefined) {
        setError('No active tab found');
        return;
      }

      // Check if the tab URL is accessible
      if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
        setError('Unsupported page. Open a regular webpage to extract events.');
        return;
      }

      // Preflight: try asking content script directly for heuristics
      const heuristics = await new Promise<any>((resolve) => {
        try {
          chrome.tabs.sendMessage(tab.id as number, { type: 'REQUEST_PAGE_CANDIDATES' }, (resp) => {
            const err = chrome.runtime.lastError;
            if (err || !resp || !resp.ok) {
              resolve(null);
            } else {
              resolve(resp.payload);
            }
          });
        } catch {
          resolve(null);
        }
      });

      // Primary: ask service worker for full pipeline
      await new Promise<void>((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'RUN_EXTRACTION', tabId: tab.id },
          (response) => {
            const err = chrome.runtime.lastError;
            if (!err && response && typeof response.ok === 'boolean') {
              if (response.ok) {
                setResults(response.results);
                if (response.results.ok) {
                  const highConfidenceIndices = response.results.data
                    .map((event: EventItem, index: number) => ({ event, index }))
                    .filter(({ event }: { event: EventItem; index: number }) => (event.confidence || 0) >= 0.7)
                    .map(({ index }: { event: EventItem; index: number }) => index);
                  setSelectedEvents(new Set(highConfidenceIndices));
                }
              } else {
                setError(response.error || 'Extraction failed');
              }
              resolve();
              return;
            }

            // Fallback: if SW failed, but we have heuristics, present simple events
            if (heuristics && heuristics.timeTags && heuristics.timeTags.length > 0) {
              console.warn('[Popup] SW unavailable. Using heuristics fallback.');
              const simpleEvents: EventItem[] = heuristics.timeTags.map((tag: string) => ({
                sourceUrl: heuristics.url,
                title: `Event from ${heuristics.pageTitle}`,
                start: new Date().toISOString(),
                confidence: 0.3,
                rawSnippets: [tag]
              }));
              setResults({ ok: true, data: simpleEvents });
            } else {
              const baseMsg = err?.message || 'Extraction failed – service worker did not respond';
              const fileHint = tab.url?.startsWith('file://') 
                ? '\nTip: For local files, enable “Allow access to file URLs” for this extension in chrome://extensions and refresh the page.'
                : '';
              setError(baseMsg + fileHint);
            }
            resolve();
          }
        );
      });
    } catch (err) {
      console.error('[Popup] runExtraction error', err);
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
      runningRef.current = false;
    }
  };

  const openSettings = () => {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open('options.html');
    }
  };

  const handleEventSelect = (index: number, checked: boolean) => {
    const newSelected = new Set(selectedEvents);
    if (checked) {
      newSelected.add(index);
    } else {
      newSelected.delete(index);
    }
    setSelectedEvents(newSelected);
  };

  const handleEventEdit = (event: EventItem) => {
    setEditingEvent({ ...event });
  };

  const handleEventSave = (updatedEvent: EventItem) => {
    if (!results) return;
    
    if (results.ok) {
      const newData = [...results.data];
      const index = newData.findIndex(e => e.title === updatedEvent.title);
      if (index !== -1) {
        newData[index] = updatedEvent;
        setResults({ ...results, data: newData });
      }
    } else {
      const newPartial = [...results.partial];
      const index = newPartial.findIndex(e => e.title === updatedEvent.title);
      if (index !== -1) {
        newPartial[index] = updatedEvent;
        setResults({ ...results, partial: newPartial });
      }
    }
    
    setEditingEvent(null);
  };

  const handleBulkCreate = async () => {
    if (!results || selectedEvents.size === 0) return;
    
    try {
      setProcessing(true);
      // Ensure auth before attempting to write
      if (calendars.length === 0) {
        ensureAuth();
        setProcessing(false);
        return;
      }
      
      const eventsToProcess: EventItem[] = [];
      if (results.ok) {
        results.data.forEach((event, index) => {
          if (selectedEvents.has(index)) {
            eventsToProcess.push(event);
          }
        });
      } else {
        results.partial.forEach((event, index) => {
          if (selectedEvents.has(index)) {
            eventsToProcess.push(event);
          }
        });
      }
      
      // Send to service worker for calendar creation
      const response = await chrome.runtime.sendMessage({
        type: 'WRITE_EVENTS',
        items: eventsToProcess,
        calendarId
      });
      
      if (response.ok) {
        // Show success message
        alert(`Successfully processed ${eventsToProcess.length} events!`);
        // Clear selection
        setSelectedEvents(new Set());
        // Refresh results
        runExtraction();
      } else {
        throw new Error(response.error || 'Failed to create events');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create events');
    } finally {
      setProcessing(false);
    }
  };

  const getConfidenceClass = (confidence: number) => {
    if (confidence >= 0.7) return 'confidence-high';
    if (confidence >= 0.4) return 'confidence-medium';
    return 'confidence-low';
  };

  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const formatDate = (iso: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, m, d] = iso.split('-');
      return `${y}/${m}/${d}`;
    }
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  };
  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  if (loading) {
    return (
      <div>
        <div className="header" style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
          <div>
            <h1 style={{margin:0}}>Event Scraper</h1>
            <p style={{margin:'4px 0 0 0'}}>Extract events from web pages</p>
          </div>
          <button className="btn btn-secondary" onClick={openSettings}>Settings</button>
        </div>
        <div className="loading" style={{marginTop:12}}>
          <p>Analyzing page for events...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <div className="header" style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
          <div>
            <h1 style={{margin:0}}>Event Scraper</h1>
            <p style={{margin:'4px 0 0 0'}}>Extract events from web pages</p>
          </div>
          <div style={{display:'flex',gap:8}}>
            <button className="btn btn-secondary" onClick={openSettings}>Settings</button>
            <button className="btn btn-primary" onClick={runExtraction}>Run Extraction</button>
          </div>
        </div>
        
        <div className="error" style={{marginTop:12}}>
          <strong>Error:</strong> {error}
        </div>
      </div>
    );
  }

  if (!results) {
    return (
      <div>
        <div className="header" style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
          <div>
            <h1 style={{margin:0}}>Event Scraper</h1>
            <p style={{margin:'4px 0 0 0'}}>Extract events from web pages</p>
          </div>
          <div style={{display:'flex',gap:8}}>
            <button className="btn btn-secondary" onClick={openSettings}>Settings</button>
            <button className="btn btn-primary" onClick={runExtraction}>Run Extraction</button>
          </div>
        </div>
        <div className="section" style={{marginTop:12}}>
          <p>No results available yet. Click Run Extraction on a regular webpage, then review events here.</p>
        </div>
      </div>
    );
  }

  const validEvents = results.ok ? results.data : [];
  const invalidEvents = results.ok ? [] : results.partial;
  const hasValidEvents = validEvents.length > 0;
  const hasInvalidEvents = invalidEvents.length > 0;

  return (
    <div>
      <div className="header" style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <div>
          <h1 style={{margin:0}}>Event Scraper</h1>
          <p style={{margin:'4px 0 0 0'}}>Found {validEvents.length + invalidEvents.length} potential events</p>
        </div>
        <div style={{display:'flex',gap:8}}>
          <button className="btn btn-secondary" onClick={openSettings}>Settings</button>
          <button className="btn" onClick={runExtraction}>Refresh</button>
        </div>
      </div>

      {hasValidEvents && (
        <div className="section">
          <div className="bulk-actions">
            <h3>Ready Events ({validEvents.length})</h3>
            <div className="form-group" style={{gap:8}}>
              <label>Calendar:</label>
              <select 
                value={calendarId} 
                onChange={async (e) => {
                  const id = e.target.value;
                  setCalendarId(id);
                  try { await chrome.storage.sync.set({ defaultCalendar: id }); } catch {}
                }}
              >
                {calendars.length > 0 ? (
                  calendars.map(cal => (
                    <option key={cal.id} value={cal.id}>{cal.summary}</option>
                  ))
                ) : (
                  <option value="primary">Primary (default)</option>
                )}
              </select>
          {authError && (
            <button className="btn" onClick={ensureAuth}>Sign in to Google</button>
          )}
        </div>
        {authError && (
          <div className="help-text" style={{maxWidth: 320}}>
            {authError}
            {extInfo && (
              <>
                <br />
                Extension ID: <code>{extInfo.id}</code>
                <br />
                Manifest OAuth Client ID: <code>{extInfo.clientId || 'N/A'}</code>
                <br />
                Ensure your Google OAuth Client (type: Chrome Extension) is configured with this Extension ID, then update <code>extension/manifest.json</code> and rebuild.
              </>
            )}
          </div>
        )}
            <button 
              className="btn btn-success" 
              onClick={handleBulkCreate}
              disabled={selectedEvents.size === 0 || processing}
            >
              {processing ? 'Processing...' : `Create Selected (${selectedEvents.size})`}
            </button>
          </div>

          {validEvents.map((event, index) => (
            <div key={index} className="event-item">
              <div className="checkbox-group">
                <input
                  type="checkbox"
                  checked={selectedEvents.has(index)}
                  onChange={(e) => handleEventSelect(index, e.target.checked)}
                />
                <span className="event-title">{event.title}</span>
                <span className={`confidence-badge ${getConfidenceClass(event.confidence || 0)}`}>
                  {(event.confidence || 0).toFixed(1)}
                </span>
              </div>
              
              <div className="event-details">
                <div><strong>Start:</strong> {event.allDay ? formatDate(event.start) : formatDateTime(event.start)}</div>
                {event.end && <div><strong>End:</strong> {event.allDay ? formatDate(event.end) : formatDateTime(event.end)}</div>}
                {event.location && <div><strong>Location:</strong> {event.location}</div>}
                {event.description && <div><strong>Description:</strong> {event.description}</div>}
                {event.allDay && <div><em>All-day event</em></div>}
              </div>
              
              <div className="event-actions">
                <button 
                  className="btn btn-secondary" 
                  onClick={() => handleEventEdit(event)}
                >
                  Edit
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {hasInvalidEvents && (
        <div className="section">
          <h2 className="section-title">⚠️ Needs Fixing ({invalidEvents.length})</h2>
          {!results.ok && results.errors && (
            <div className="error">
              <strong>Validation Errors:</strong>
              <ul>
                {results.errors.map((error, index) => (
                  <li key={index}>{error}</li>
                ))}
              </ul>
            </div>
          )}
          
          {invalidEvents.map((event, index) => (
            <div key={index} className="event-item">
              <div className="event-title">{event.title}</div>
              <div className="event-details">
                <div><strong>Start:</strong> {event.allDay ? formatDate(event.start) : formatDateTime(event.start)}</div>
                {event.end && <div><strong>End:</strong> {event.allDay ? formatDate(event.end) : formatDateTime(event.end)}</div>}
                {event.location && <div><strong>Location:</strong> {event.location}</div>}
                {event.description && <div><strong>Description:</strong> {event.description}</div>}
              </div>
              
              <div className="event-actions">
                <button 
                  className="btn btn-secondary" 
                  onClick={() => handleEventEdit(event)}
                >
                  Edit
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!hasValidEvents && !hasInvalidEvents && (
        <div className="section">
          <p>No events found on this page.</p>
          <button className="btn btn-primary" onClick={runExtraction}>
            Try Again
          </button>
        </div>
      )}

      {editingEvent && (
        <EventEditModal
          event={editingEvent}
          onSave={handleEventSave}
          onCancel={() => setEditingEvent(null)}
        />
      )}
    </div>
  );
};

interface EventEditModalProps {
  event: EventItem;
  onSave: (event: EventItem) => void;
  onCancel: () => void;
}

const EventEditModal: React.FC<EventEditModalProps> = ({ event, onSave, onCancel }) => {
  const [editedEvent, setEditedEvent] = useState<EventItem>(event);

  const handleSave = () => {
    onSave(editedEvent);
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0,0,0,0.8)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000
    }}>
      <div style={{
        background: '#2a2a2a',
        border: '1px solid #404040',
        borderRadius: '8px',
        padding: '20px',
        width: '90%',
        maxWidth: '350px'
      }}>
        <h3 style={{ margin: '0 0 16px 0', color: '#fff' }}>Edit Event</h3>
        
        <div className="form-group">
          <label>Title:</label>
          <input
            type="text"
            value={editedEvent.title}
            onChange={(e) => setEditedEvent({...editedEvent, title: e.target.value})}
          />
        </div>
        
        <div className="form-group">
          <label>Start Date/Time:</label>
          <input
            type="datetime-local"
            value={editedEvent.start.slice(0, 16)}
            onChange={(e) => setEditedEvent({...editedEvent, start: e.target.value})}
          />
        </div>
        
        <div className="form-group">
          <label>End Date/Time:</label>
          <input
            type="datetime-local"
            value={editedEvent.end?.slice(0, 16) || ''}
            onChange={(e) => setEditedEvent({...editedEvent, end: e.target.value})}
          />
        </div>
        
        <div className="form-group">
          <label>Location:</label>
          <input
            type="text"
            value={editedEvent.location || ''}
            onChange={(e) => setEditedEvent({...editedEvent, location: e.target.value})}
          />
        </div>
        
        <div className="form-group">
          <label>Description:</label>
          <textarea
            value={editedEvent.description || ''}
            onChange={(e) => setEditedEvent({...editedEvent, description: e.target.value})}
            rows={3}
          />
        </div>
        
        <div className="checkbox-group">
          <input
            type="checkbox"
            checked={editedEvent.allDay || false}
            onChange={(e) => setEditedEvent({...editedEvent, allDay: e.target.checked})}
          />
          <label>All-day event</label>
        </div>
        
        <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
          <button className="btn btn-primary" onClick={handleSave}>
            Save
          </button>
          <button className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

// Render the popup
const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<Popup />);
