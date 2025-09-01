# Quick Installation Guide

## 🚀 Get Started in 5 Minutes

### 1. Build the Extension
```bash
npm install
npm run build
```

### 2. Load in Chrome
1. Open `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked"
4. Select the `extension/dist` folder

### 3. Set Up Google OAuth
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project and enable Google Calendar API
3. Create OAuth 2.0 credentials for Chrome Extension
4. Get your extension ID from `chrome://extensions/`
5. Add the extension ID to your OAuth client
6. Copy the Client ID and update `extension/dist/manifest.json`

### 4. Configure AI (Optional)
1. Click the extension icon
2. Click ⚙️ settings
3. Enter your OpenAI API key
4. Or enable "Heuristics only" mode

### 5. Test It!
1. Open `test-page.html` in your browser
2. Click the extension icon
3. Watch it detect events automatically!

## 📁 Final Structure
```
extension/dist/
├── manifest.json      # Extension manifest
├── popup.html        # Main popup interface
├── options.html      # Settings page
├── popup.js          # Popup logic
├── options.js        # Options logic
├── content.js        # Content script
├── sw.js            # Service worker
└── client.js        # Shared dependencies
```

## 🔧 Troubleshooting
- **OAuth errors**: Check your Client ID in manifest.json
- **No events found**: Try refreshing the page or check console logs
- **API key errors**: Enter your OpenAI key or enable heuristics-only mode

## 🎯 Next Steps
- Test on real websites with event information
- Customize your preferred calendar and timezone
- Explore the heuristics-only mode for privacy
- Check the full README.md for detailed documentation
