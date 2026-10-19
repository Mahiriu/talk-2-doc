import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {BrowserRouter} from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './api/queryClient';
import './index.css'
import App from './App.jsx'
import { applyStoredTextSize } from './utils/textSize'
import { applyStoredTheme } from './utils/theme'
import { installHoverKinds } from './utils/hoverKinds'

// Before the first paint, so a saved text size never flashes in at the default.
applyStoredTextSize()
// Same for dark mode: the saved mode is on before anything is drawn.
applyStoredTheme()
// Hover looks for blue / green / cancel-type buttons (see utils/hoverKinds.js).
installHoverKinds()

// Empty string is a safe default when VITE_GOOGLE_CLIENT_ID isn't configured
// yet — the provider just won't be able to complete a Google sign-in until
// it's set in frontend/.env (see .env.example).
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </GoogleOAuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
