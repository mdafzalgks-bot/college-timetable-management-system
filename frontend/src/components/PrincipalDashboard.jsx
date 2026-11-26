import React, { useEffect, useState } from "react";
import { getApi } from "../api";

import TimetableView from "./TimetableView";
import Teachers from "./Teachers";
import Subjects from "./Subjects";
import Students from "./Students";
import Rooms from "./Rooms";
import Availability from "./Availability";

import "../timetable.css";

const TABS = [
    { id: "timetable", label: "Timetable" },
    { id: "availability", label: "Free Rooms & Teachers" },
    { id: "teachers", label: "Teachers" },
    { id: "subjects", label: "Subjects" },
    { id: "students", label: "Students" },
    { id: "rooms", label: "Rooms" },
    { id: "logs", label: "Activity Log" }
];

function PrincipalDashboard({ onLogout, onOpenPublic }) {

    const [tab, setTab] = useState("timetable");
    const [stats, setStats] = useState(null);
    const [logs, setLogs] = useState([]);

    const loadStats = async () => {
        try {
            const res = await getApi().get("/dashboard-stats");
            setStats(res.data);
        } catch {
            // Silent fallback
        }
    };

    const loadLogs = async () => {
        try {
            const res = await getApi().get("/activity-logs");
            setLogs(res.data);
        } catch {
            // Silent fallback
        }
    };

    useEffect(() => {
        loadStats();
        if (tab === "logs") loadLogs();
    }, [tab]);

    return (

        <div className="dashboard">

            <div className="topbar">

                <div>
                    <h2>College Timetable</h2>
                    <p className="muted">
                        Signed in as {sessionStorage.getItem("name")}
                    </p>
                </div>

                <div>
                    <button type="button" className="tab" onClick={onOpenPublic}>
                        Preview Student View
                    </button>
                    <button onClick={onLogout}>
                        Logout
                    </button>
                </div>

            </div>

            {stats && (
                <div className="stats-grid">
                    <div className="stat-card">
                        <div className="stat-num">{stats.teachers}</div>
                        <div className="stat-label">Faculty Members</div>
                    </div>
                    <div className="stat-card">
                        <div className="stat-num">{stats.students}</div>
                        <div className="stat-label">Enrolled Students</div>
                    </div>
                    <div className="stat-card">
                        <div className="stat-num">{stats.classrooms} / {stats.labs}</div>
                        <div className="stat-label">Classrooms / Labs</div>
                    </div>
                    <div className="stat-card">
                        <div className="stat-num">{stats.scheduled_classes}</div>
                        <div className="stat-label">
                            Scheduled Slots
                            {stats.busiest_teacher && ` • Top: ${stats.busiest_teacher.name}`}
                        </div>
                    </div>
                </div>
            )}

            <div className="tabs">

                {TABS.map((t) => (

                    <button
                        key={t.id}
                        className={tab === t.id ? "tab active" : "tab"}
                        onClick={() => setTab(t.id)}
                    >
                        {t.label}
                    </button>

                ))}

            </div>

            {tab === "timetable" && <TimetableView onLogout={onLogout} />}
            {tab === "availability" && <Availability onLogout={onLogout} />}
            {tab === "teachers" && <Teachers onLogout={onLogout} />}
            {tab === "subjects" && <Subjects onLogout={onLogout} />}
            {tab === "students" && <Students onLogout={onLogout} />}
            {tab === "rooms" && <Rooms onLogout={onLogout} />}

            {tab === "logs" && (
                <div className="panel">
                    <h3>Recent Admin Activity Log</h3>
                    {logs.length === 0 ? (
                        <p className="muted">No activity recorded yet.</p>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>Time</th>
                                    <th>Admin</th>
                                    <th>Action</th>
                                    <th>Details</th>
                                </tr>
                            </thead>
                            <tbody>
                                {logs.map((l) => (
                                    <tr key={l.log_id}>
                                        <td>{l.timestamp}</td>
                                        <td><strong>{l.admin_name}</strong></td>
                                        <td>{l.action_type}</td>
                                        <td>{l.description}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}

        </div>

    );

}

export default PrincipalDashboard;