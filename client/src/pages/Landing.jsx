import { Link } from 'react-router-dom';
import {
    Users, Code2, Bot, Trophy, CalendarDays, MessageSquare,
    ArrowRight, Sparkles, Shield, Zap, Mic
} from 'lucide-react';
import './Landing.css';

const features = [
    {
        icon: Users,
        title: 'Live Session Management',
        description: 'Mentors run small-group PLD sessions in real time — track attendance, grade students, and capture notes as the session happens.'
    },
    {
        icon: Code2,
        title: 'Collaborative Workshops',
        description: 'A shared coding workspace with real sandboxed execution in Python, JavaScript, C, C++, Java and C#. Safe code runs instantly; unsafe code is AI-simulated.'
    },
    {
        icon: Bot,
        title: 'AI Tutor & Feedback',
        description: 'Students practice with an AI tutor that explains code, hints at mistakes and rates quality. Mentors generate personalized feedback reports in one click.'
    },
    {
        icon: MessageSquare,
        title: 'Discord Integration',
        description: 'Session reminders and performance reports land straight in student Discord DMs — with full plain-text fallbacks so nothing is ever lost.'
    },
    {
        icon: Trophy,
        title: 'Leaderboards',
        description: 'Multi-major rankings keep students motivated across the whole semester. Every session grade feeds the board.'
    },
    {
        icon: CalendarDays,
        title: 'Smart Scheduling',
        description: 'Weekly PLD preferences, calendar view and automatic Friday resets — the schedule manages itself.'
    },
    {
        icon: Mic,
        title: 'SmartMic Transcription',
        description: 'Mentors pace the room with a phone: record a student\'s spoken answer, AI transcribes it in seconds — Azerbaijani, English, Russian or Turkish — and files it into their session notes.'
    },
    {
        icon: Shield,
        title: 'Secure by Design',
        description: 'Sandboxed code execution with per-language static scanning, rotating refresh tokens, strict role-based access on every endpoint, and grades visible only to their owner.'
    }
];

const stats = [
    { value: '5min', label: 'session setup' },
    { value: '6+', label: 'languages executed' },
    { value: '<5s', label: 'sandbox timeout' },
    { value: '100%', label: 'report delivery' }
];

export default function Landing() {
    return (
        <div className="landing">
            <nav className="landing-nav">
                <div className="landing-nav-brand">
                    <Sparkles size={22} />
                    <span>PLD Manager</span>
                </div>
                <div className="landing-nav-actions">
                    <Link to="/login" className="landing-link">Log in</Link>
                    <Link to="/register" className="landing-btn-primary">
                        Get Started <ArrowRight size={16} />
                    </Link>
                </div>
            </nav>

            <header className="landing-hero">
                <div className="landing-hero-badge">
                    <Zap size={14} />
                    Peer Learning Days, managed end-to-end
                </div>
                <h1>
                    Run your PLD sessions<br />
                    <span className="landing-gradient-text">like a machine.</span>
                </h1>
                <p className="landing-hero-sub">
                    One platform for mentors and students: live session tracking, collaborative
                    coding workshops, AI-generated feedback, Discord notifications and
                    semester-long leaderboards.
                </p>
                <div className="landing-hero-actions">
                    <Link to="/register" className="landing-btn-primary landing-btn-lg">
                        Create account <ArrowRight size={18} />
                    </Link>
                    <Link to="/login" className="landing-btn-ghost landing-btn-lg">
                        Log in
                    </Link>
                </div>
                <div className="landing-stats">
                    {stats.map((s) => (
                        <div key={s.label} className="landing-stat">
                            <span className="landing-stat-value">{s.value}</span>
                            <span className="landing-stat-label">{s.label}</span>
                        </div>
                    ))}
                </div>
            </header>

            <section className="landing-features">
                <h2>Everything a PLD program needs</h2>
                <div className="landing-feature-grid">
                    {features.map((f) => (
                        <div key={f.title} className="landing-feature-card">
                            <div className="landing-feature-icon">
                                <f.icon size={22} />
                            </div>
                            <h3>{f.title}</h3>
                            <p>{f.description}</p>
                        </div>
                    ))}
                </div>
            </section>

            <section className="landing-how">
                <h2>Up and running in three steps</h2>
                <div className="landing-steps">
                    <div className="landing-step">
                        <span className="landing-step-num">1</span>
                        <h3>Verify with Discord</h3>
                        <p>A code lands in your DMs. Your role — student or mentor — is detected automatically from server roles.</p>
                    </div>
                    <div className="landing-step">
                        <span className="landing-step-num">2</span>
                        <h3>Declare your major</h3>
                        <p>Pick your major and weekly PLD slot. You are matched into the right sessions with zero admin work.</p>
                    </div>
                    <div className="landing-step">
                        <span className="landing-step-num">3</span>
                        <h3>Join the session</h3>
                        <p>Live coding, instant feedback, leaderboard points. Reports and reminders arrive in Discord automatically.</p>
                    </div>
                </div>
            </section>

            <section className="landing-showcase">
                <h2>See it in action</h2>
                <p className="landing-showcase-sub">The mentor dashboard — live session tracking, performance analytics and one-click session creation. Dark and light themes included.</p>
                <div className="landing-showcase-grid">
                    <figure className="landing-showcase-item">
                        <img src="/showcase/dashboard-dark.png" alt="Mentor dashboard in dark theme" loading="lazy" />
                        <figcaption>Dark theme</figcaption>
                    </figure>
                    <figure className="landing-showcase-item">
                        <img src="/showcase/dashboard-light.png" alt="Mentor dashboard in light theme" loading="lazy" />
                        <figcaption>Light theme</figcaption>
                    </figure>
                </div>
            </section>

            <section className="landing-cta">
                <Shield size={28} />
                <h2>Built for mentors, loved by students.</h2>
                <p>Join through your Discord-verified account and get your role automatically.</p>
                <Link to="/register" className="landing-btn-primary landing-btn-lg">
                    Get Started <ArrowRight size={18} />
                </Link>
            </section>

            <footer className="landing-footer">
                <span>PLD Manager — Peer Learning Days Platform</span>
            </footer>
        </div>
    );
}
