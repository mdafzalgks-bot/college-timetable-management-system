import React, { useEffect, useState } from "react";
import axios from "axios";
import { BASE_URL, DAYS } from "../api";
import "../timetable.css";

const LABELS = {
    SUBJECT: "Class",
    LAB: "Lab",
    LIBRARY: "Library",
    SPORTS: "Sports",
    INTERVAL: "Interval",
    LUNCH: "Lunch"
};

function formatAmPm(time24) {
    if (!time24 || !time24.includes(":")) return "";
    let [h, m] = time24.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function PublicTimetable({ isLoggedIn, onSwitchToLogin }) {
    const [mode, setMode] = useState("batch");

    const [batches, setBatches] = useState([]);
    const [selectedBatchId, setSelectedBatchId] = useState("");

    const [rollInput, setRollInput] = useState("");
    const [studentProfile, setStudentProfile] = useState(null);

    const [facultyList, setFacultyList] = useState([]);
    const [selectedTeacherId, setSelectedTeacherId] = useState("");
    const [facultyMeta, setFacultyMeta] = useState(null);

    const [entries, setEntries] = useState([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        axios.get(`${BASE_URL}/public/batches`).then((res) => {
            setBatches(res.data);
            if (res.data.length > 0) {
                setSelectedBatchId(String(res.data[0].batch_id));
            }
        }).catch(() => {});

        axios.get(`${BASE_URL}/public/teachers`).then((res) => {
            setFacultyList(res.data);
            if (res.data.length > 0) {
                setSelectedTeacherId(String(res.data[0].teacher_id));
            }
        }).catch(() => {});
    }, []);

    const activeBatch = batches.find((b) => String(b.batch_id) === selectedBatchId);

    useEffect(() => {
        if (mode !== "batch") return;
        if (!activeBatch) {
            setEntries([]);
            return;
        }

        setLoading(true);
        axios
            .get(`${BASE_URL}/public/timetable`, {
                params: {
                    branch: activeBatch.branch,
                    semester: activeBatch.semester,
                    section: activeBatch.section
                }
            })
            .then((res) => setEntries(res.data))
            .catch(() => alert("Unable to load timetable"))
            .finally(() => setLoading(false));
    }, [mode, selectedBatchId, batches]);

    useEffect(() => {
        if (mode !== "faculty" || !selectedTeacherId) return;

        setLoading(true);
        axios
            .get(`${BASE_URL}/public/teacher/${selectedTeacherId}/timetable`)
            .then((res) => {
                setEntries(res.data.entries);
                setFacultyMeta(res.data);
            })
            .catch(() => alert("Unable to load faculty schedule"))
            .finally(() => setLoading(false));
    }, [mode, selectedTeacherId]);

    const handleRollSearch = async (e) => {
        e.preventDefault();
        if (!rollInput.trim()) return;

        setLoading(true);
        try {
            const res = await axios.get(`${BASE_URL}/public/student/${encodeURIComponent(rollInput.trim())}`);
            setStudentProfile(res.data.student);
            setEntries(res.data.entries);
        } catch (err) {
            setStudentProfile(null);
            setEntries([]);
            alert(err.response?.data?.message || "Student not found");
        } finally {
            setLoading(false);
        }
    };

    const switchMode = (newMode) => {
        setMode(newMode);
        setEntries([]);
        setStudentProfile(null);
        setFacultyMeta(null);
    };

    let headingTitle = "College Weekly Timetable";
    if (mode === "batch" && activeBatch) {
        headingTitle = `${activeBatch.branch.toUpperCase()} — Semester ${activeBatch.semester} (Section ${activeBatch.section.toUpperCase()}) Timetable`;
    } else if (mode === "roll" && studentProfile) {
        headingTitle = `${studentProfile.name} (${studentProfile.roll_number}) — ${studentProfile.branch} Sem ${studentProfile.semester} Sec ${studentProfile.section}`;
    } else if (mode === "faculty" && facultyMeta) {
        headingTitle = `${facultyMeta.teacher.name}'s Weekly Teaching Schedule (${facultyMeta.total_hours} hrs/week)`;
    }

    return (
        <div className="dashboard">
            <div className="topbar no-print">
                <div>
                    <h2>Student & Faculty Timetable Portal</h2>
                    <p className="muted">View or print weekly schedules without logging in</p>
                </div>

                <button onClick={onSwitchToLogin}>
                    {isLoggedIn ? "Back to Dashboard" : "Principal Login"}
                </button>
            </div>

            <div className="tabs no-print">
                <button
                    type="button"
                    className={mode === "batch" ? "tab active" : "tab"}
                    onClick={() => switchMode("batch")}
                >
                    Search by Class
                </button>
                <button
                    type="button"
                    className={mode === "roll" ? "tab active" : "tab"}
                    onClick={() => switchMode("roll")}
                >
                    Search by Roll Number
                </button>
                <button
                    type="button"
                    className={mode === "faculty" ? "tab active" : "tab"}
                    onClick={() => switchMode("faculty")}
                >
                    Faculty Schedule
                </button>
            </div>

            <div className="panel no-print">
                <div className="row" style={{ justifyContent: "space-between" }}>
                    {mode === "batch" && (
                        <div style={{ flex: 1, minWidth: "250px" }}>
                            <label htmlFor="pub-batch">Select Branch, Semester & Section</label>
                            <select
                                id="pub-batch"
                                value={selectedBatchId}
                                onChange={(e) => setSelectedBatchId(e.target.value)}
                            >
                                {batches.length === 0 ? (
                                    <option value="">No timetables published yet</option>
                                ) : (
                                    batches.map((b) => (
                                        <option key={b.batch_id} value={b.batch_id}>
                                            {b.branch} — Semester {b.semester} — Section {b.section}
                                        </option>
                                    ))
                                )}
                            </select>
                        </div>
                    )}

                    {mode === "roll" && (
                        <form onSubmit={handleRollSearch} className="row" style={{ flex: 1 }}>
                            <div style={{ flex: 1, maxWidth: "300px" }}>
                                <label htmlFor="pub-roll">Enter Your Roll Number</label>
                                <input
                                    id="pub-roll"
                                    type="text"
                                    placeholder="e.g. 101"
                                    value={rollInput}
                                    onChange={(e) => setRollInput(e.target.value)}
                                    required
                                />
                            </div>
                            <button type="submit" style={{ marginTop: "18px" }}>
                                Find My Timetable
                            </button>
                        </form>
                    )}

                    {mode === "faculty" && (
                        <div style={{ flex: 1, minWidth: "250px" }}>
                            <label htmlFor="pub-fac">Select Faculty Member</label>
                            <select
                                id="pub-fac"
                                value={selectedTeacherId}
                                onChange={(e) => setSelectedTeacherId(e.target.value)}
                            >
                                {facultyList.length === 0 ? (
                                    <option value="">No faculty members found</option>
                                ) : (
                                    facultyList.map((t) => (
                                        <option key={t.teacher_id} value={t.teacher_id}>
                                            {t.name}
                                        </option>
                                    ))
                                )}
                            </select>
                        </div>
                    )}

                    {entries.length > 0 && (
                        <button
                            type="button"
                            className="tab"
                            onClick={() => window.print()}
                            style={{ marginTop: "18px" }}
                        >
                            Print / Save PDF
                        </button>
                    )}
                </div>
            </div>

            <div className="panel print-area">
                <h3 style={{ textAlign: "center", marginBottom: "16px" }}>
                    {headingTitle}
                </h3>

                {loading ? (
                    <p className="muted" style={{ textAlign: "center" }}>Loading timetable...</p>
                ) : entries.length === 0 ? (
                    <p className="muted" style={{ textAlign: "center" }}>
                        {mode === "roll"
                            ? "Enter your roll number above and click Find My Timetable."
                            : "No timetable entries to display."}
                    </p>
                ) : (
                    <div className="week-grid">
                        {DAYS.map((d) => {
                            const list = entries.filter((en) => en.day === d);
                            return (
                                <div key={d} className="week-col">
                                    <div className="week-col-header">{d}</div>
                                    {list.length === 0 ? (
                                        <p className="muted" style={{ padding: "8px", fontSize: "13px" }}>
                                            {mode === "faculty" ? "Free day" : "No classes"}
                                        </p>
                                    ) : (
                                        list.map((en) => (
                                            <div
                                                key={en.is_break ? "p-brk-" + d + "-" + en.entry_type : "p-" + en.timetable_id}
                                                className={"entry week-card type-" + en.entry_type}
                                            >
                                                <div className="entry-time">
                                                    {formatAmPm(en.start_time)} - {formatAmPm(en.end_time)}
                                                </div>
                                                <div className="entry-title">
                                                    {en.subject_name || LABELS[en.entry_type] || en.entry_type}
                                                </div>
                                                {mode === "faculty" ? (
                                                    <div className="muted" style={{ fontSize: "12px" }}>
                                                        {en.branch} Sem {en.semester}-{en.section} • Room {en.room_number}
                                                    </div>
                                                ) : (
                                                    en.teacher_name && (
                                                        <div className="muted" style={{ fontSize: "12px" }}>
                                                            {en.teacher_name} • Room {en.room_number}
                                                        </div>
                                                    )
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

export default PublicTimetable;