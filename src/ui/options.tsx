import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';

interface OptionsState {
  apiKey: string;
  model: string;
  apiProvider: string;
  defaultCalendar: string;
  deadlineDefaultTime: string;
  useHeuristicsOnly: boolean;
  defaultTimezone: string;
}

const Options: React.FC = () => {
  const [options, setOptions] = useState<OptionsState>({
    apiKey: '',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    apiProvider: 'openrouter',
    defaultCalendar: 'primary',
    deadlineDefaultTime: '23:59',
    useHeuristicsOnly: false,
    defaultTimezone: 'Europe/Amsterdam'
  });
  
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [calendars, setCalendars] = useState<Array<{ id: string; summary: string }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadOptions();
    loadCalendars();
  }, []);

  const loadOptions = async () => {
    try {
      const stored = await chrome.storage.sync.get({
        apiKey: '',
        model: 'meta-llama/llama-3.3-70b-instruct:free',
        apiProvider: 'openrouter',
        defaultCalendar: 'primary',
        deadlineDefaultTime: '23:59',
        useHeuristicsOnly: false,
        defaultTimezone: 'Europe/Amsterdam'
      });
      setOptions(stored as OptionsState);
    } catch (error) {
      console.error('Failed to load options:', error);
    }
  };

  const loadCalendars = async () => {
    try {
      chrome.runtime.sendMessage({ type: 'LIST_CALENDARS' }, (response) => {
        const err = chrome.runtime.lastError;
        if (err || !response || !response.ok) {
          console.error('Failed to load calendars:', err?.message || response?.error);
          // fallback
          setCalendars([{ id: 'primary', summary: 'Primary Calendar' }]);
          return;
        }
        const list = response.calendars || [];
        setCalendars(list.length ? list : [{ id: 'primary', summary: 'Primary Calendar' }]);
        // if stored default not in list, keep primary
        if (list.length && !list.find((c: any) => c.id === options.defaultCalendar)) {
          setOptions(prev => ({ ...prev, defaultCalendar: list[0].id }));
        }
      });
    } catch (error) {
      console.error('Failed to load calendars:', error);
      setCalendars([{ id: 'primary', summary: 'Primary Calendar' }]);
    }
  };

  const saveOptions = async () => {
    try {
      setLoading(true);
      await chrome.storage.sync.set(options);
      setStatus({ type: 'success', message: 'Settings saved successfully!' });
      
      // Clear status after 3 seconds
      setTimeout(() => setStatus(null), 3000);
    } catch (error) {
      setStatus({ 
        type: 'error', 
        message: `Failed to save settings: ${error instanceof Error ? error.message : 'Unknown error'}` 
      });
    } finally {
      setLoading(false);
    }
  };

  const clearAllData = async () => {
    if (!confirm('This will clear all local data and settings. Are you sure?')) {
      return;
    }
    
    try {
      setLoading(true);
      
      // Clear sync storage
      await chrome.storage.sync.clear();
      
      // Clear local storage
      await chrome.storage.local.clear();
      
      // Reset options to defaults
              const defaults = {
          apiKey: '',
          model: 'meta-llama/llama-3.3-70b-instruct:free',
          apiProvider: 'openrouter',
          defaultCalendar: 'primary',
          deadlineDefaultTime: '23:59',
          useHeuristicsOnly: false,
          defaultTimezone: 'Europe/Amsterdam'
        };
      
      setOptions(defaults);
      setStatus({ type: 'success', message: 'All data cleared successfully!' });
      
      setTimeout(() => setStatus(null), 3000);
    } catch (error) {
      setStatus({ 
        type: 'error', 
        message: `Failed to clear data: ${error instanceof Error ? error.message : 'Unknown error'}` 
      });
    } finally {
      setLoading(false);
    }
  };

  const testApiKey = async () => {
    if (!options.apiKey) {
      setStatus({ type: 'error', message: 'Please enter an API key first' });
      return;
    }
    
    try {
      setLoading(true);
      
      let testUrl: string;
      let headers: Record<string, string>;
      
      if (options.apiProvider === 'openrouter') {
        testUrl = 'https://openrouter.ai/api/v1/models';
        headers = {
          'Authorization': `Bearer ${options.apiKey}`,
          'HTTP-Referer': 'https://event-scraper-extension.com',
          'X-Title': 'Event Scraper Extension'
        };
      } else {
        testUrl = 'https://api.openai.com/v1/models';
        headers = {
          'Authorization': `Bearer ${options.apiKey}`
        };
      }
      
      const response = await fetch(testUrl, { headers });
      
      if (response.ok) {
        setStatus({ type: 'success', message: `${options.apiProvider === 'openrouter' ? 'OpenRouter' : 'OpenAI'} API key is valid!` });
      } else {
        const errorText = await response.text();
        setStatus({ type: 'error', message: `API key test failed: ${response.status} ${response.statusText} - ${errorText}` });
      }
    } catch (error) {
      setStatus({ 
        type: 'error', 
        message: `API key test failed: ${error instanceof Error ? error.message : 'Network error'}` 
      });
    } finally {
      setLoading(false);
      setTimeout(() => setStatus(null), 5000);
    }
  };

  const handleInputChange = (field: keyof OptionsState, value: string | boolean) => {
    setOptions(prev => ({ ...prev, [field]: value }));
  };

  return (
    <div>
      <div className="oauth-section">
        <h3>🔐 Google Calendar Authentication</h3>
        <p>
          To use this extension, you'll need to authenticate with Google Calendar. 
          Click the extension icon on any webpage to start the OAuth flow.
        </p>
      </div>

      <div className="section">
        <h2 className="section-title">AI Configuration</h2>
        
        <div className="form-group">
          <label>API Provider</label>
          <select
            value={options.apiProvider}
            onChange={(e) => handleInputChange('apiProvider', e.target.value)}
          >
            <option value="openrouter">OpenRouter (Recommended)</option>
            <option value="openai">OpenAI</option>
          </select>
          <div className="help-text">
            OpenRouter provides access to multiple AI models including free options
          </div>
        </div>
        
        <div className="form-group">
          <label>API Key</label>
          <input
            type="password"
            value={options.apiKey}
            onChange={(e) => handleInputChange('apiKey', e.target.value)}
            placeholder={options.apiProvider === 'openrouter' ? 'sk-or-...' : 'sk-...'}
          />
          <div className="help-text">
            {options.apiProvider === 'openrouter' ? (
              <>
                Get your API key from <a href="https://openrouter.ai/keys" target="_blank" style={{color: '#007acc'}}>OpenRouter</a>
              </>
            ) : (
              <>
                Get your API key from <a href="https://platform.openai.com/api-keys" target="_blank" style={{color: '#007acc'}}>OpenAI Platform</a>
              </>
            )}
          </div>
        </div>
        
        <div className="form-group">
          <label>AI Model</label>
          <select
            value={options.model}
            onChange={(e) => handleInputChange('model', e.target.value)}
          >
            {options.apiProvider === 'openrouter' ? (
              <>
                <option value="meta-llama/llama-3.3-70b-instruct:free">Llama 3.3 70B (Free)</option>
                <option value="meta-llama/llama-3.1-8b-instruct:free">Llama 3.1 8B (Free)</option>
                <option value="anthropic/claude-3.5-sonnet:free">Claude 3.5 Sonnet (Free)</option>
                <option value="google/gemini-pro:free">Gemini Pro (Free)</option>
                <option value="openai/gpt-4o-mini:free">GPT-4o Mini (Free)</option>
                <option value="meta-llama/llama-3.3-70b-instruct">Llama 3.3 70B (Paid)</option>
                <option value="anthropic/claude-3.5-sonnet">Claude 3.5 Sonnet (Paid)</option>
                <option value="openai/gpt-4o">GPT-4o (Paid)</option>
              </>
            ) : (
              <>
                <option value="gpt-4o-mini">GPT-4o Mini (Recommended)</option>
                <option value="gpt-4o">GPT-4o</option>
                <option value="gpt-4-turbo">GPT-4 Turbo</option>
                <option value="gpt-3.5-turbo">GPT-3.5 Turbo</option>
              </>
            )}
          </select>
        </div>
        
        <div className="checkbox-group">
          <input
            type="checkbox"
            id="heuristicsOnly"
            checked={options.useHeuristicsOnly}
            onChange={(e) => handleInputChange('useHeuristicsOnly', e.target.checked)}
          />
          <label htmlFor="heuristicsOnly">
            Use heuristics only (no AI processing)
          </label>
        </div>
        <div className="help-text">
          When enabled, the extension will only use pattern matching and won't send data to AI services
        </div>
      </div>

      <div className="section">
        <h2 className="section-title">Calendar Preferences</h2>
        
        <div className="form-group">
          <label>Default Calendar</label>
          <select
            value={options.defaultCalendar}
            onChange={(e) => handleInputChange('defaultCalendar', e.target.value)}
          >
            {calendars.map(cal => (
              <option key={cal.id} value={cal.id}>{cal.summary}</option>
            ))}
          </select>
        </div>
        
        <div className="form-group">
          <label>Default Timezone</label>
          <select
            value={options.defaultTimezone}
            onChange={(e) => handleInputChange('defaultTimezone', e.target.value)}
          >
            <option value="Europe/Amsterdam">Europe/Amsterdam</option>
            <option value="America/New_York">America/New_York</option>
            <option value="America/Los_Angeles">America/Los_Angeles</option>
            <option value="Europe/London">Europe/London</option>
            <option value="Asia/Tokyo">Asia/Tokyo</option>
            <option value="Asia/Hong_Kong">Asia/Hong_Kong</option>
            <option value="Australia/Sydney">Australia/Sydney</option>
          </select>
        </div>
        
        <div className="form-group">
          <label>Deadline Default Time</label>
          <input
            type="time"
            value={options.deadlineDefaultTime}
            onChange={(e) => handleInputChange('deadlineDefaultTime', e.target.value)}
          />
          <div className="help-text">
            Time to use for all-day events like deadlines (when no specific time is given)
          </div>
        </div>
      </div>

      <div className="section">
        <h2 className="section-title">Actions</h2>
        
        <div className="actions">
          <button 
            className="btn btn-primary" 
            onClick={saveOptions}
            disabled={loading}
          >
            {loading ? 'Saving...' : 'Save Settings'}
          </button>
          
          <button 
            className="btn btn-secondary" 
            onClick={testApiKey}
            disabled={loading || !options.apiKey}
          >
            Test API Key
          </button>
          
          <button 
            className="btn btn-danger" 
            onClick={clearAllData}
            disabled={loading}
          >
            Clear All Data
          </button>
        </div>
        
        {status && (
          <div className={`status ${status.type}`}>
            {status.message}
          </div>
        )}
      </div>

      <div className="section">
        <h2 className="section-title">Privacy & Security</h2>
        
        <div className="help-text" style={{fontSize: '14px', lineHeight: '1.5'}}>
          <p><strong>Data Usage:</strong></p>
          <ul style={{margin: '8px 0', paddingLeft: '20px'}}>
            <li>Your API key is stored locally in Chrome's secure storage</li>
            <li>Page content is only sent to AI services when AI processing is enabled</li>
            <li>Heuristics-only mode processes everything locally</li>
            <li>Calendar data is sent directly to Google (not through our servers)</li>
          </ul>
          
          <p><strong>Local Storage:</strong></p>
          <ul style={{margin: '8px 0', paddingLeft: '20px'}}>
            <li>Recent extraction results are cached locally</li>
            <li>Settings are synced across your Chrome profile</li>
            <li>No data is stored on external servers</li>
          </ul>
        </div>
      </div>
    </div>
  );
};

// Render the options page
const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<Options />);
