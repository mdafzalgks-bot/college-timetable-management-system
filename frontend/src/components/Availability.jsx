import React, { useEffect, useState } from "react";
import { getApi, DAYS } from "../api";

function formatAmPm(time24) {
    if (!time24 || !time24.includes(":")) return "";
    let [h, m] = time24.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function formatWindowAmPm(windowStr) {
    if (!windowStr || !windowStr.includes(" - ")) return windowStr;
    const [s, e] = windowStr.split(" - ");
    return `${formatAmPm(s)} - ${formatAmPm(e)}`;
}

function Availability({ onLogout }) {
    const [day, setDay] = useState("Monday");
    const [startTime, setStartTime] = useState("10:00");
    const [endTime, setEndTime] = useState("11:00");
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);

    const handleError = (error, fallback) => {
        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }
    };

    const searchAvailability = async (e) => {
        if (e) e.preventDefault();
        setLoading(true);
        try {
            const res = await getApi().get("/availability", {
                params: { day, start_time: startTime, end_time: endTime }
            });
            setData(res.data);
        } catch (error) {
            handleError(error, "Unable to check availability");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        searchAvailability();
    }, []);

    const freeClassrooms = data ? data.free_rooms.filter((r) => r.room_type === "CLASSROOM") : [];
    const freeLabs = data ? data.free_rooms.filter((r) => r.room_type === "LAB") : [];

    return (
        <div>
            <div className="panel">
                <h3>Live Free Rooms & Free Teachers Finder</h3>
                <p className="muted">
                    Select a day and time window to see which teachers and rooms are free, along with their full free timings for that day.
                </p>

                <form onSubmit={searchAvailability} className="form-grid" style={{ marginTop: "12px" }}>
                    <div>
                        <label htmlFor="av-day">Day</label>
                        <select
                            id="av-day"
                            value={day}
                            onChange={(e) => setDay(e.target.value)}
                        >
                            {DAYS.map((d) => (
                                <option key={d} value={d}>{d}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="av-start">Starts ({formatAmPm(startTime)})</label>
                        <input
                            id="av-start"
                            type="time"
                            min="09:00"
                            max="16:00"
                            value={startTime}
                            onChange={(e) => setStartTime(e.target.value)}
                            required
                        />
                    </div>

                    <div>
                        <label htmlFor="av-end">Ends ({formatAmPm(endTime)})</label>
                        <input
                            id="av-end"
                            type="time"
                            min="09:00"
                            max="16:00"
                            value={endTime}
                            onChange={(e) => setEndTime(e.target.value)}
                            required
                        />
                    </div>

                    <div style={{ display: "flex", alignItems: "flex-end" }}>
                        <button type="submit" disabled={loading}>
                            {loading ? "Checking..." : "Find Free Slots"}
                        </button>
                    </div>
                </form>
            </div>

            {data && (
                <>
                    <div className="form-grid">
                        {/* Free Teachers with Exact Free Time Slots */}
                        <div className="panel">
                            <h3 style={{ color: "#15803d" }}>
                                Free Teachers ({data.free_teachers.length})
                            </h3>
                            <p className="muted" style={{ marginBottom: "10px" }}>
                                Free during <strong>{formatAmPm(startTime)} - {formatAmPm(endTime)}</strong> on {day}:
                            </p>

                            {data.free_teachers.length === 0 ? (
                                <p className="muted">All teachers are busy during this slot.</p>
                            ) : (
                                data.free_teachers.map((t) => (
                                    <div key={t.teacher_id} className="entry type-SUBJECT">
                                        <div className="entry-title">{t.name}</div>
                                        <div className="muted">
                                            Subjects: {t.subjects || "General / Not assigned yet"}
                                        </div>
                                        <div style={{ marginTop: "6px", fontSize: "13px", color: "#166534", fontWeight: 600 }}>
                                            Free Timings ({day}):{" "}
                                            {t.free_windows && t.free_windows.length > 0
                                                ? t.free_windows.map(formatWindowAmPm).join(" | ")
                                                : `${formatAmPm(startTime)} - ${formatAmPm(endTime)}`}
                                        </div>
                                        {t.mobile && <div className="muted">Mobile: {t.mobile}</div>}
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Free Rooms & Labs with Exact Free Time Slots */}
                        <div className="panel">
                            <h3 style={{ color: "#1d4ed8" }}>
                                Free Rooms & Labs ({data.free_rooms.length})
                            </h3>
                            <p className="muted" style={{ marginBottom: "10px" }}>
                                Available during <strong>{formatAmPm(startTime)} - {formatAmPm(endTime)}</strong> on {day}:
                            </p>

                            {freeClassrooms.length > 0 && (
                                <div style={{ marginBottom: "14px" }}>
                                    <strong>Classrooms ({freeClassrooms.length})</strong>
                                    {freeClassrooms.map((r) => (
                                        <div key={r.room_id} className="entry type-LIBRARY" style={{ marginTop: "6px" }}>
                                            <div className="entry-title">
                                                Room {r.room_number} ({r.capacity} seats)
                                            </div>
                                            <div style={{ fontSize: "13px", color: "#1e40af", fontWeight: 600 }}>
                                                Free Timings ({day}):{" "}
                                                {r.free_windows && r.free_windows.length > 0
                                                    ? r.free_windows.map(formatWindowAmPm).join(" | ")
                                                    : `${formatAmPm(startTime)} - ${formatAmPm(endTime)}`}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {freeLabs.length > 0 && (
                                <div>
                                    <strong>Labs ({freeLabs.length})</strong>
                                    {freeLabs.map((r) => (
                                        <div key={r.room_id} className="entry type-LAB" style={{ marginTop: "6px" }}>
                                            <div className="entry-title">
                                                {r.room_number} ({r.capacity} seats)
                                            </div>
                                            <div style={{ fontSize: "13px", color: "#9a3412", fontWeight: 600 }}>
                                                Free Timings ({day}):{" "}
                                                {r.free_windows && r.free_windows.length > 0
                                                    ? r.free_windows.map(formatWindowAmPm).join(" | ")
                                                    : `${formatAmPm(startTime)} - ${formatAmPm(endTime)}`}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {data.free_rooms.length === 0 && (
                                <p className="muted">All rooms and labs are occupied during this time.</p>
                            )}
                        </div>
                    </div>

                    {/* Ongoing Classes in this Slot */}
                    <div className="panel">
                        <h3>Classes Running During {day} ({formatAmPm(startTime)} - {formatAmPm(endTime)})</h3>
                        {data.busy_entries.length === 0 ? (
                            <p className="muted">No classes are scheduled during this slot.</p>
                        ) : (
                            <table>
                                <thead>
                                    <tr>
                                        <th>Time</th>
                                        <th>Class / Batch</th>
                                        <th>Subject</th>
                                        <th>Teacher</th>
                                        <th>Room</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.busy_entries.map((en) => (
                                        <tr key={en.timetable_id}>
                                            <td>{formatAmPm(en.start_time)} - {formatAmPm(en.end_time)}</td>
                                            <td>{en.branch} Sem {en.semester} Sec {en.section}</td>
                                            <td>{en.subject_name || en.entry_type}</td>
                                            <td>{en.teacher_name || "-"}</td>
                                            <td>{en.room_number || "-"}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

export default Availability;