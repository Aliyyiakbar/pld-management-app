import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic, Square, ArrowLeft, Save, Loader, User } from 'lucide-react';
import { getSessions, saveStudentNotes } from '../api';
import api from '../api';
import { useToast } from '../context/ToastContext';
import '../pages/Dashboard.css';

export default function SmartMicRemote() {
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [sessions, setSessions] = useState([]);
    const [sessionId, setSessionId] = useState('');
    const [students, setStudents] = useState([]);
    const [selectedStudentId, setSelectedStudentId] = useState(null);

    const [isRecording, setIsRecording] = useState(false);
    const [recordingTime, setRecordingTime] = useState(0);
    const [transcribing, setTranscribing] = useState(false);
    const [transcript, setTranscript] = useState('');
    const [saving, setSaving] = useState(false);

    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const timerRef = useRef(null);
    const streamRef = useRef(null);

    useEffect(() => {
        getSessions()
            .then((res) => {
                const all = Array.isArray(res.data) ? res.data : [];
                const active = all.filter((s) => s.status === 'active' || s.status === 'scheduled');
                setSessions(active);
                if (active.length > 0) {
                    setSessionId(active[0].id);
                    setStudents(active[0].students || []);
                }
            })
            .catch(() => showToast('Sessiyalar yüklənmədi', 'error'));
        return () => {
            if (timerRef.current) clearInterval(timerRef.current);
            if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSessionChange = (e) => {
        const sid = e.target.value;
        setSessionId(sid);
        const sess = sessions.find((s) => s.id === sid);
        setStudents(sess ? sess.students || [] : []);
        setSelectedStudentId(null);
        setTranscript('');
    };

    const handleStartRecording = async () => {
        if (!selectedStudentId) {
            showToast('Əvvəl tələbə seç', 'error');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                    channelCount: 1,
                },
            });
            streamRef.current = stream;
            const mediaRecorder = new MediaRecorder(stream);
            mediaRecorderRef.current = mediaRecorder;
            audioChunksRef.current = [];

            mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) audioChunksRef.current.push(event.data);
            };

            mediaRecorder.onstop = () => {
                const mimeType = mediaRecorder.mimeType || 'audio/webm';
                const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
                stream.getTracks().forEach((track) => track.stop());
                uploadForTranscription(audioBlob, mimeType);
            };

            mediaRecorder.start(1000);
            setIsRecording(true);
            setRecordingTime(0);
            timerRef.current = setInterval(() => setRecordingTime((p) => p + 1), 1000);
            if (navigator.vibrate) navigator.vibrate(50);
        } catch (err) {
            console.error('Mic error:', err);
            showToast('Mikrofon açılmadı — HTTPS və icazə lazımdır', 'error');
        }
    };

    const handleStopRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);
            if (timerRef.current) clearInterval(timerRef.current);
        }
    };

    const uploadForTranscription = async (audioBlob, mimeType) => {
        setTranscribing(true);
        setTranscript('');
        try {
            const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
            const formData = new FormData();
            formData.append('audio', audioBlob, `answer.${ext}`);
            const res = await api.post('/api/ai/transcribe', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
                timeout: 90000,
            });
            setTranscript(res.data.transcript || '');
        } catch (err) {
            console.error('Transcription error:', err);
            showToast(err.response?.data?.error || 'Transcription alınmadı', 'error');
        } finally {
            setTranscribing(false);
        }
    };

    const handleSaveToNotes = async () => {
        if (!transcript.trim() || !selectedStudentId || !sessionId) return;
        setSaving(true);
        try {
            const student = students.find((s) => s.id === selectedStudentId);
            const stamp = new Date().toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' });
            const entry = `[SmartMic ${stamp}]\n${transcript.trim()}`;
            const combined = student?.notes ? `${student.notes}\n\n${entry}` : entry;
            await saveStudentNotes(sessionId, selectedStudentId, combined);
            setStudents((prev) => prev.map((s) => (s.id === selectedStudentId ? { ...s, notes: combined } : s)));
            showToast('Qeydlərə əlavə olundu', 'success');
            setTranscript('');
        } catch (err) {
            console.error('Save notes error:', err);
            showToast('Qeyd yadda saxlanmadı', 'error');
        } finally {
            setSaving(false);
        }
    };

    const fmt = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    const selected = students.find((s) => s.id === selectedStudentId);

    return (
        <div className="dashboard-container" style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                <button onClick={() => navigate(-1)} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ArrowLeft size={16} /> Back
                </button>
                <h1 style={{ fontSize: 22, margin: 0 }}>SmartMic</h1>
                <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                    Tələbənin danışıq cavabını yaz — AI transcribe edir — qeydlərə əlavə et
                </span>
            </div>

            <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 13, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>Session</label>
                <select
                    value={sessionId}
                    onChange={handleSessionChange}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: 'var(--bg-input)', color: 'var(--text-main)', border: '1px solid var(--border-color)' }}
                >
                    {sessions.length === 0 && <option value="">Aktiv sessiya yoxdur</option>}
                    {sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.groupName || s.name || 'Session'} — {s.status}
                        </option>
                    ))}
                </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10, marginBottom: 20 }}>
                {students.map((st) => (
                    <button
                        key={st.id}
                        onClick={() => !isRecording && setSelectedStudentId(st.id)}
                        style={{
                            padding: '12px 8px',
                            borderRadius: 10,
                            border: selectedStudentId === st.id ? '2px solid #dc2626' : '1px solid var(--border-color)',
                            background: selectedStudentId === st.id ? 'rgba(220,38,38,0.12)' : 'var(--bg-card)',
                            color: 'var(--text-main)',
                            cursor: isRecording ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 6,
                        }}
                    >
                        <User size={20} />
                        <span style={{ fontSize: 13 }}>{st.name || st.discord}</span>
                    </button>
                ))}
                {students.length === 0 && (
                    <p style={{ color: 'var(--text-secondary)', fontSize: 13, gridColumn: '1/-1' }}>Bu sessiyada tələbə yoxdur.</p>
                )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
                <button
                    onClick={isRecording ? handleStopRecording : handleStartRecording}
                    disabled={transcribing}
                    style={{
                        width: 64,
                        height: 64,
                        borderRadius: '50%',
                        border: 'none',
                        background: isRecording ? '#dc2626' : '#16a34a',
                        color: 'white',
                        cursor: transcribing ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: isRecording ? '0 0 0 6px rgba(220,38,38,0.25)' : '0 0 0 6px rgba(22,163,74,0.15)',
                    }}
                >
                    {isRecording ? <Square size={24} /> : <Mic size={26} />}
                </button>
                <div>
                    <div style={{ fontFamily: 'monospace', fontSize: 22, color: isRecording ? '#f87171' : 'var(--text-secondary)' }}>
                        {fmt(recordingTime)}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {isRecording
                            ? `Yazılır: ${selected?.name || ''} — dayandırmaq üçün bas`
                            : transcribing
                              ? 'Transcribe olunur…'
                              : selected
                                ? `${selected.name} üçün yazmağa hazır`
                                : 'Tələbə seç və yaz'}
                    </div>
                </div>
                {transcribing && <Loader size={20} className="spin" style={{ marginLeft: 'auto' }} />}
            </div>

            {(transcript || transcribing) && (
                <div style={{ marginBottom: 16 }}>
                    <label style={{ fontSize: 13, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>
                        Transcript {selected ? `— ${selected.name}` : ''} (redaktə edə bilərsən)
                    </label>
                    <textarea
                        value={transcript}
                        onChange={(e) => setTranscript(e.target.value)}
                        rows={6}
                        placeholder={transcribing ? 'Gözləyin…' : ''}
                        style={{
                            width: '100%',
                            padding: 12,
                            borderRadius: 8,
                            background: 'var(--bg-input)',
                            color: 'var(--text-main)',
                            border: '1px solid var(--border-color)',
                            fontFamily: 'inherit',
                            fontSize: 14,
                            resize: 'vertical',
                        }}
                    />
                    <button
                        onClick={handleSaveToNotes}
                        disabled={saving || !transcript.trim()}
                        className="btn-primary"
                        style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 6 }}
                    >
                        <Save size={15} /> {saving ? 'Saxlanılır…' : 'Qeydlərə əlavə et'}
                    </button>
                </div>
            )}
        </div>
    );
}
