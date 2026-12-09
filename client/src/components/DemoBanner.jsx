import { useEffect, useState } from 'react';

// Shown only when the server reports PLD_DEMO_MODE — tells visitors the data
// is throwaway and points at the source repo.
export default function DemoBanner() {
    const [demo, setDemo] = useState(false);
    useEffect(() => {
        let alive = true;
        fetch('/api/config')
            .then((r) => (r.ok ? r.json() : null))
            .then((cfg) => { if (alive && cfg && cfg.demoMode) setDemo(true); })
            .catch(() => {});
        return () => { alive = false; };
    }, []);
    if (!demo) return null;
    return (
        <div style={{
            position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 9999,
            background: 'rgba(99, 102, 241, 0.12)', backdropFilter: 'blur(6px)',
            borderTop: '1px solid var(--border-color)',
            color: 'var(--text-secondary)', fontSize: '12px', textAlign: 'center',
            padding: '5px 12px', pointerEvents: 'none',
        }}>
            Demo mode — data resets on restart ·{' '}
            <a href="https://github.com/Aliyyiakbar/pld-management-app" target="_blank" rel="noreferrer"
               style={{ color: 'var(--color-primary)', pointerEvents: 'auto' }}>source on GitHub</a>
        </div>
    );
}
