import React from 'react';

export default class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, info) {
        console.error('[ErrorBoundary] Uncaught render error:', error, info);
    }

    handleReload = () => {
        window.location.reload();
    };

    render() {
        if (this.state.hasError) {
            return (
                <div style={{
                    minHeight: '100vh',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '1rem',
                    padding: '2rem',
                    textAlign: 'center'
                }}>
                    <h2 style={{ margin: 0 }}>Something went wrong</h2>
                    <p style={{ color: 'var(--text-secondary, #9ca3af)', maxWidth: 420 }}>
                        The page hit an unexpected error. Reloading usually fixes it —
                        if it keeps happening, tell your mentor.
                    </p>
                    <button
                        onClick={this.handleReload}
                        style={{
                            padding: '0.6rem 1.4rem',
                            borderRadius: 10,
                            border: 'none',
                            background: 'var(--color-primary, #D32F2F)',
                            color: '#fff',
                            fontWeight: 600,
                            cursor: 'pointer'
                        }}
                    >
                        Reload page
                    </button>
                </div>
            );
        }
        return this.props.children;
    }
}
