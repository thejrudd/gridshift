// Mobile + tablet top bar (hidden on lg+ via CSS — sidebar handles desktop nav)
export default function NavBar({ darkMode, onToggleDarkMode, onMenuOpen, onSearchOpen, seasonSelector = null, onConnectLeague = null, scrolled = false }) {
  return (
    <header
      className={`nav-bar${scrolled ? ' scrolled' : ''}`}
    >
      {/* Left: theme toggle + search */}
      <div className="nav-bar-group flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="nav-bar-btn"
          data-tour="theme-toggle"
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {darkMode ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="5" />
              <line x1="12" y1="1" x2="12" y2="3" />
              <line x1="12" y1="21" x2="12" y2="23" />
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
              <line x1="1" y1="12" x2="3" y2="12" />
              <line x1="21" y1="12" x2="23" y2="12" />
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>

        {/* Search — the only way into global search on mobile, where there is no
            keyboard to press Cmd+K on */}
        {onSearchOpen && (
          <button
            type="button"
            onClick={onSearchOpen}
            className="nav-bar-btn"
            data-tour="global-search"
            aria-label="Search GridShift"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="16.5" y1="16.5" x2="21" y2="21" />
            </svg>
          </button>
        )}
      </div>

      {/* Center: wordmark — occupies the middle grid track so it centers between
          controls without colliding on narrow 360-375px screens */}
      <div className="nav-bar-wordmark pointer-events-none flex min-w-0 items-center justify-center gap-1.5 overflow-hidden">
        <span
          className="nav-bar-wordmark__brand font-display font-bold text-sm"
          style={{ color: 'var(--color-label)', letterSpacing: '0.12em' }}
        >
          GRID
        </span>
        <span
          className="w-px h-3 shrink-0"
          style={{ background: 'var(--color-separator)' }}
        />
        <span
          className="nav-bar-wordmark__brand font-display text-sm"
          style={{ color: 'var(--color-label-secondary)', letterSpacing: '0.10em' }}
        >
          SHIFT
        </span>
      </div>

      {/* Right: league-year selector (when connected) + overflow menu */}
      <div className="nav-bar-group flex items-center justify-end gap-1">
        {seasonSelector}
        {onConnectLeague && (
          <button
            type="button"
            onClick={onConnectLeague}
            data-tour="connect-league"
            aria-label="Connect league"
            className="inline-flex h-11 shrink-0 items-center active:opacity-70"
          >
            <span
              className="nav-bar-connect-pill inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold"
              style={{ background: 'var(--color-fill)', color: 'var(--color-label)', border: '1px solid var(--color-separator)' }}
            >
              Connect<span className="hidden min-[480px]:inline">&nbsp;League</span>
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={onMenuOpen}
          className="nav-bar-btn"
          data-tour="app-menu"
          aria-label="Open menu"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="12" cy="19" r="1.75" />
          </svg>
        </button>
      </div>
    </header>
  );
}
