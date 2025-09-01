# Event Scraper → Google Calendar Chrome Extension

A Chrome extension that automatically extracts events from web pages and adds them to Google Calendar using AI-powered analysis and heuristic pattern matching.

## Features

- **Smart Event Extraction**: Uses both AI (OpenAI) and heuristic pattern matching to find events
- **Google Calendar Integration**: Direct OAuth integration with Google Calendar API
- **Deduplication**: Automatically detects and updates existing events instead of creating duplicates
- **Flexible Processing**: Choose between AI-powered extraction or heuristics-only mode
- **Event Validation**: Built-in validation ensures all events have required fields
- **Privacy-First**: No data is stored on external servers; everything is processed locally or through secure APIs

## Installation

### Prerequisites

1. **Google Cloud Project**: You'll need to set up OAuth 2.0 credentials
2. **OpenAI API Key**: For AI-powered event extraction (optional)

### Setup Google OAuth

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the Google Calendar API
4. Go to "Credentials" → "Create Credentials" → "OAuth 2.0 Client IDs"
5. Choose "Chrome Extension" as the application type
6. Get your extension ID from Chrome (see step below)
7. Add your extension ID to the OAuth client
8. Copy the Client ID

### Get Extension ID

1. Load the extension (see steps below)
2. Go to `chrome://extensions/`
3. Find "Event Scraper → Google Calendar" and copy the ID
4. Update the `manifest.json` file with your Client ID

### Build and Install

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Build the extension**:
   ```bash
   npm run build
   ```

3. **Load in Chrome**:
   - Open `chrome://extensions/`
   - Enable "Developer mode" (top right)
   - Click "Load unpacked"
   - Select the `extension/dist` folder

4. **Update OAuth Client ID**:
   - Edit `extension/dist/manifest.json`
   - Replace `<REPLACE_WITH_OAUTH_CLIENT_ID>` with your actual Client ID

5. **Configure the extension**:
   - Click the extension icon
   - Click the ⚙️ settings button
   - Enter your OpenAI API key (optional)
   - Choose your preferred settings

## Usage

### Basic Workflow

1. **Navigate to a webpage** with event information
2. **Click the extension icon** in your browser toolbar
3. **Review extracted events** in the popup
4. **Edit events** if needed (title, time, location, etc.)
5. **Select events** you want to add to calendar
6. **Click "Create Selected"** to add to Google Calendar

### Event Types Detected

- **Meetings**: "Team meeting at 2 PM tomorrow"
- **Deadlines**: "Project submission due Friday"
- **Events**: "Conference on March 15th"
- **Appointments**: "Doctor appointment at 10:30 AM"
- **Classes**: "Math class every Monday at 9 AM"

### Heuristics vs AI

- **Heuristics Mode**: Fast, privacy-focused, uses pattern matching only
- **AI Mode**: More accurate, understands context, requires OpenAI API key

## Configuration

### AI Settings

- **API Key**: Your OpenAI API key for AI-powered extraction
- **Model**: Choose between GPT-4o Mini, GPT-4o, or GPT-3.5 Turbo
- **Heuristics Only**: Enable to use pattern matching without AI

### Calendar Settings

- **Default Calendar**: Choose which Google Calendar to use
- **Default Timezone**: Set your preferred timezone (default: Europe/Amsterdam)
- **Deadline Time**: Time for all-day events like deadlines (default: 23:59)

## Privacy & Security

- **Local Storage**: All settings and recent results stored locally
- **Secure APIs**: Direct communication with Google Calendar and OpenAI APIs
- **No Server**: Extension doesn't send data to any external servers
- **OAuth**: Secure Google authentication using Chrome's identity API

## Troubleshooting

### Common Issues

1. **"Missing AI API key" error**:
   - Go to options page and enter your OpenAI API key
   - Or enable "Heuristics only" mode

2. **OAuth authentication fails**:
   - Check that your OAuth Client ID is correct in manifest.json
   - Ensure Google Calendar API is enabled in your Google Cloud project

3. **No events found**:
   - Try refreshing the page
   - Check if the page has event-related content
   - Try enabling AI mode for better extraction

4. **Events not appearing in calendar**:
   - Check your Google Calendar permissions
   - Verify the selected calendar in the popup
   - Check for any error messages in the popup

### Debug Mode

1. Open `chrome://extensions/`
2. Find the extension and click "Details"
3. Enable "Allow access to file URLs" if needed
4. Click "Service Worker" to see console logs

## Development

### Project Structure

```
src/
├── lib/                 # Core libraries
│   ├── extract-heuristics.ts  # Pattern matching
│   ├── llm-client.ts          # AI API integration
│   ├── validator.ts            # Event validation
│   ├── dedupe.ts              # Duplicate detection
│   ├── calendar.ts             # Google Calendar API
│   └── time.ts                # Timezone utilities
├── ui/                  # User interface
│   ├── popup.html/tsx         # Main popup
│   └── options.html/tsx       # Settings page
├── content.ts          # Content script
└── sw.ts              # Service worker
```

### Building

```bash
# Development
npm run dev

# Production build
npm run build

# Preview production build
npm run preview
```

### Testing

1. Build the extension: `npm run build`
2. Load in Chrome with developer mode
3. Navigate to a test page with event information
4. Click the extension icon and test functionality

## API Reference

### EventItem Type

```typescript
type EventItem = {
  id?: string;
  sourceUrl: string;
  title: string;
  description?: string;
  location?: string;
  start: string;        // ISO 8601 with timezone
  end?: string;         // ISO 8601 with timezone
  allDay?: boolean;
  timezone?: string;
  attendees?: Attendee[];
  labels?: string[];
  confidence?: number;  // 0–1
  rawSnippets?: string[];
};
```

### Message Types

- `RUN_EXTRACTION`: Start event extraction on current page
- `GET_CACHED_RESULTS`: Retrieve cached extraction results
- `WRITE_EVENTS`: Write events to Google Calendar
- `CLEAR_CACHE`: Clear cached data for current tab

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

MIT License - see LICENSE file for details

## Support

For issues and questions:
1. Check the troubleshooting section above
2. Review the console logs in the service worker
3. Open an issue on GitHub with detailed information

## Changelog

### v0.1.0
- Initial release
- Basic event extraction (heuristics + AI)
- Google Calendar integration
- Event validation and editing
- Settings page with API configuration
- Dark mode UI
