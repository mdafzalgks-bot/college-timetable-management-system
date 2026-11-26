import React, { useEffect, useState } from "react";
import { getApi, DAYS } from "../api";
import BatchFields from "./BatchFields";
import BreaksPanel from "./BreaksPanel";

const TYPES = [
    { value: "SUBJECT", label: "Class" },
    { value: "LAB", label: "Lab (Practical)" },
    { value: "LIBRARY", label: "Library" },
    { value: "SPORTS", label: "Sports" }
];

const LABELS = {
    SUBJECT: "Class",
    LAB: "Lab",
    LIBRARY: "Library",
    SPORTS: "Sports",
    INTERVAL: "Interval",
    LUNCH: "Lunch"
};

const emptyForm = {
    entry_type: "SUBJECT",
    start_time: "09:00",
    end_time: "10:00",
    subject_name: "",
    teacher_name: "",
    room_id: ""
};

function toMinutes(time) {
    if (!time) return 0;
    const [h, m] = time.split(":").map(Number);
    return h * 60 + m;
}

function toTime(value) {
    return (
        String(Math.floor(value / 60)).padStart(2, "0") + ":" +
        String(value % 60).padStart(2, "0")
    );
}

function formatAmPm(time24) {
    if (!time24 || !time24.includes(":")) return "";
    let [h, m] = time24.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function labEnd(start, breaks) {
    const s = toMinutes(start);
    let end = s + 180;

    for (let i = 0; i < 5; i++) {
        let extra = 0;
        breaks.forEach((b) => {
            const bs = toMinutes(b.start_time);
            const be = toMinutes(b.end_time);
            if (bs > s && bs < end) extra += be - bs;
        });
        end = s + 180 + extra;
    }

    return end > 16 * 60 ? "16:00" : toTime(end);
}

// Automatically calculate next continuous slot (skipping breaks if needed)
function getNextSlot(lastEndTime, breaks) {
    let nextStart = toMinutes(lastEndTime);

    // If nextStart lands inside or at the start of a break, jump to break end
    let shifted = true;
    while (shifted) {
        shifted = false;
        for (const b of breaks) {
            const bs = toMinutes(b.start_time);
            const be = toMinutes(b.end_time);
            if (nextStart >= bs && nextStart < be) {
                nextStart = be;
                shifted = true;
            }
        }
    }

    if (nextStart >= 16 * 60) {
        return { start_time: "09:00", end_time: "10:00" };
    }

    let nextEnd = nextStart + 60;
    // If a break starts before nextEnd, cap nextEnd at break start
    for (const b of breaks) {
        const bs = toMinutes(b.start_time);
        if (bs > nextStart && bs < nextEnd) {
            nextEnd = bs;
        }
    }

    if (nextEnd > 16 * 60) nextEnd = 16 * 60;

    return {
        start_time: toTime(nextStart),
        end_time: toTime(nextEnd)
    };
}

function TimetableView({ onLogout }) {
    const [batches, setBatches] = useState([]);
    const [teachers, setTeachers] = useState([]);
    const [subjects, setSubjects] = useState([]);
    const [rooms, setRooms] = useState([]);
    const [breaks, setBreaks] = useState([]);

    const [batch, setBatch] = useState({ branch: "", semester: "", section: "" });
    const [entries, setEntries] = useState([]);

    const [viewMode, setViewMode] = useState("day");
    const [day, setDay] = useState("Monday");
    const [selectedDays, setSelectedDays] = useState(["Monday"]);
    const [cloneTargetDay, setCloneTargetDay] = useState("");
    const [generating, setGenerating] = useState(false);

    const [form, setForm] = useState(emptyForm);
    const [editId, setEditId] = useState(null);

    const handleError = (error, fallback) => {
        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }
    };

    const loadLists = async () => {
        try {
            const api = getApi();
            const [o, t, s, r, b] = await Promise.all([
                api.get("/options"),
                api.get("/teachers"),
                api.get("/subjects"),
                api.get("/rooms"),
                api.get("/breaks")
            ]);

            setBatches(o.data.batches);
            setTeachers(t.data);
            setSubjects(s.data);
            setRooms(r.data);
            setBreaks(b.data);

            return o.data.batches;
        } catch (error) {
            handleError(error, "Unable to load data");
            return [];
        }
    };

    useEffect(() => {
        loadLists().then((list) => {
            if (list.length > 0) {
                setBatch({
                    branch: list[0].branch,
                    semester: String(list[0].semester),
                    section: list[0].section
                });
            }
        });
    }, []);

    useEffect(() => {
        if (form.entry_type === "LAB" && form.start_time) {
            setForm((prev) => ({ ...prev, end_time: labEnd(prev.start_time, breaks) }));
        }
    }, [breaks]);

    const batchReady =
        batch.branch.trim() !== "" && batch.semester !== "" && batch.section.trim() !== "";

    const fetchEntries = async () => {
        try {
            const response = await getApi().get("/timetable", {
                params: {
                    branch: batch.branch.trim(),
                    semester: batch.semester,
                    section: batch.section.trim()
                }
            });
            setEntries(response.data);
        } catch (error) {
            handleError(error, "Unable to load timetable");
        }
    };

    useEffect(() => {
        if (!batchReady) {
            setEntries([]);
            return;
        }
        const timer = setTimeout(fetchEntries, 300);
        return () => clearTimeout(timer);
    }, [batch]);

    const currentBatchObj = batches.find(
        (b) =>
            b.branch.toLowerCase() === batch.branch.trim().toLowerCase() &&
            String(b.semester) === String(batch.semester) &&
            b.section.toLowerCase() === batch.section.trim().toLowerCase()
    );

    const enrolledStudents = currentBatchObj ? currentBatchObj.student_count : 0;

    const needsDetails = form.entry_type === "SUBJECT" || form.entry_type === "LAB";

    const subjectSuggestions = subjects.filter(
        (s) =>
            s.branch.toLowerCase() === batch.branch.trim().toLowerCase() &&
            String(s.semester) === String(batch.semester)
    );

    const typedSubject = form.subject_name.trim().toLowerCase();
    const matchedTeachers = typedSubject
        ? teachers.filter((t) =>
            t.subjects.some(
                (s) =>
                    s.subject_name.toLowerCase() === typedSubject &&
                    s.branch.toLowerCase() === batch.branch.trim().toLowerCase() &&
                    String(s.semester) === String(batch.semester)
            )
        )
        : [];
    const otherTeachers = teachers.filter(
        (t) => !matchedTeachers.some((m) => m.teacher_id === t.teacher_id)
    );

    const wantedRoom = form.entry_type === "LAB" ? "LAB" : "CLASSROOM";
    const roomOptions = rooms.filter((r) => r.room_type === wantedRoom);

    const handleQuickBatchSelect = (e) => {
        const val = e.target.value;
        if (!val) return;
        const selected = batches.find((b) => String(b.batch_id) === val);
        if (selected) {
            setBatch({
                branch: selected.branch,
                semester: String(selected.semester),
                section: selected.section
            });
        }
    };

    const handleType = (value) => {
        setForm({
            ...form,
            entry_type: value,
            room_id: "",
            end_time: value === "LAB" ? labEnd(form.start_time, breaks) : form.end_time
        });
    };

    const handleStart = (value) => {
        const nextEnd = form.entry_type === "LAB"
            ? labEnd(value, breaks)
            : toTime(Math.min(16 * 60, toMinutes(value) + 60));
        setForm({
            ...form,
            start_time: value,
            end_time: nextEnd
        });
    };

    const toggleDay = (d) => {
        if (selectedDays.includes(d)) {
            setSelectedDays(selectedDays.filter((x) => x !== d));
        } else {
            setSelectedDays(DAYS.filter((x) => x === d || selectedDays.includes(x)));
        }
    };

    const handleTab = (d) => {
        setDay(d);
        setCloneTargetDay("");
        if (!editId) {
            setSelectedDays([d]);
        }
    };

    const resetForm = (advanceFromEndTime = null) => {
        if (advanceFromEndTime) {
            const next = getNextSlot(advanceFromEndTime, breaks);
            setForm({
                ...emptyForm,
                start_time: next.start_time,
                end_time: next.end_time
            });
        } else {
            setForm(emptyForm);
        }
        setEditId(null);
    };

    const saveTimetableRequest = async (body) => {
        if (editId) {
            return getApi().put(`/timetable/${editId}`, body);
        }
        return getApi().post("/timetable", body);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!batchReady) {
            alert("Enter a branch and a section, and choose a semester first");
            return;
        }

        if (selectedDays.length === 0) {
            alert("Choose at least one day");
            return;
        }

        const body = {
            branch: batch.branch.trim(),
            semester: Number(batch.semester),
            section: batch.section.trim(),
            start_time: form.start_time,
            end_time: form.end_time,
            entry_type: form.entry_type
        };

        if (editId) {
            body.day = selectedDays[0];
        } else {
            body.days = selectedDays;
        }

        if (needsDetails) {
            body.subject_name = form.subject_name.trim();
            body.teacher_name = form.teacher_name.trim();
            body.room_id = Number(form.room_id);
        }

        try {
            const response = await saveTimetableRequest(body);
            alert(response.data.message);
            // Automatically continue time to the next slot!
            resetForm(editId ? null : form.end_time);
            fetchEntries();
            loadLists();
        } catch (error) {
            if (error.response?.data?.capacity_exceeded) {
                const proceed = window.confirm(
                    error.response.data.message + "\n\nDo you still want to assign this room?"
                );
                if (proceed) {
                    try {
                        const retryRes = await saveTimetableRequest({ ...body, ignore_capacity: true });
                        alert(retryRes.data.message);
                        resetForm(editId ? null : form.end_time);
                        fetchEntries();
                        loadLists();
                        return;
                    } catch (retryErr) {
                        handleError(retryErr, "Could not save entry");
                        return;
                    }
                }
                return;
            }
            handleError(error, "Could not save entry");
        }
    };

    const handleCloneDay = async () => {
        if (!cloneTargetDay) {
            alert("Select a target day to copy to");
            return;
        }

        try {
            const res = await getApi().post("/timetable/clone", {
                branch: batch.branch.trim(),
                semester: Number(batch.semester),
                section: batch.section.trim(),
                from_day: day,
                to_day: cloneTargetDay
            });
            alert(res.data.message);
            setCloneTargetDay("");
            fetchEntries();
            loadLists();
        } catch (error) {
            handleError(error, "Could not copy schedule");
        }
    };

    const handleAutoGenerate = async () => {
        if (!batchReady) {
            alert("Enter a branch, semester, and section first");
            return;
        }

        const ok = window.confirm(
            `Auto-generate weekly classes for ${batch.branch} Sem ${batch.semester} Sec ${batch.section}?\n\n` +
            `This will schedule 3 classes per subject across free slots without any teacher, room, or break clashes.`
        );
        if (!ok) return;

        setGenerating(true);
        try {
            const res = await getApi().post("/timetable/auto-generate", {
                branch: batch.branch.trim(),
                semester: Number(batch.semester),
                section: batch.section.trim(),
                classes_per_subject: 3
            });
            alert(res.data.message);
            setViewMode("week");
            fetchEntries();
            loadLists();
        } catch (error) {
            handleError(error, "Could not auto-generate timetable");
        } finally {
            setGenerating(false);
        }
    };

    const handleExportCsv = () => {
        if (!batchReady || entries.length === 0) {
            alert("No timetable entries to export");
            return;
        }

        const headers = ["Day", "Start Time", "End Time", "Type", "Subject", "Teacher", "Room", "Students / Capacity"];
        const csvRows = [headers.join(",")];

        entries.forEach((en) => {
            const seatInfo = en.room_capacity ? `${en.student_count}/${en.room_capacity}` : "-";
            const row = [
                en.day,
                formatAmPm(en.start_time),
                formatAmPm(en.end_time),
                LABELS[en.entry_type] || en.entry_type,
                en.subject_name || (en.is_break ? LABELS[en.entry_type] : "-"),
                en.teacher_name || "-",
                en.room_number || "-",
                seatInfo
            ].map((val) => `"${String(val).replace(/"/g, '""')}"`);
            csvRows.push(row.join(","));
        });

        const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${batch.branch}_Sem${batch.semester}_Sec${batch.section}_Timetable.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const handleClearBatch = async () => {
        if (!batchReady) return;
        const ok = window.confirm(
            `Delete ALL scheduled classes for ${batch.branch} Semester ${batch.semester} Section ${batch.section}?`
        );
        if (!ok) return;

        try {
            const res = await getApi().delete("/timetable/batch", {
                params: {
                    branch: batch.branch.trim(),
                    semester: batch.semester,
                    section: batch.section.trim()
                }
            });
            alert(res.data.message);
            fetchEntries();
            loadLists();
        } catch (error) {
            handleError(error, "Could not clear batch timetable");
        }
    };

    const handleEdit = (en) => {
        setEditId(en.timetable_id);
        setSelectedDays([en.day]);
        setDay(en.day);
        setViewMode("day");

        setForm({
            entry_type: en.entry_type,
            start_time: en.start_time,
            end_time: en.end_time,
            subject_name: en.subject_name || "",
            teacher_name: en.teacher_name || "",
            room_id: en.room_id ? String(en.room_id) : ""
        });

        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleDelete = async (id) => {
        if (!window.confirm("Remove this entry?")) return;

        try {
            await getApi().delete(`/timetable/${id}`);
            if (editId === id) resetForm();
            fetchEntries();
            loadLists();
        } catch (error) {
            handleError(error, "Could not remove entry");
        }
    };

    const dayEntries = entries.filter((en) => en.day === day);
    const classCount = dayEntries.filter((en) => !en.is_break).length;

    const formatSeatStatus = (stuCnt, cap) => {
        if (!cap) return "";
        const diff = cap - stuCnt;
        if (diff >= 0) {
            return ` • ${stuCnt}/${cap} students (${diff} seats free)`;
        }
        return ` • ${stuCnt}/${cap} students (Overfull by ${Math.abs(diff)}!)`;
    };

    return (
        <div>
            <div className="panel no-print">
                <div className="row" style={{ justifyContent: "space-between", marginBottom: "10px" }}>
                    <div>
                        <h3>Which timetable?</h3>
                        {currentBatchObj && (
                            <p className="muted">
                                Class Strength: <strong>{enrolledStudents} students</strong> | Scheduled Classes: <strong>{currentBatchObj.entries}</strong>
                            </p>
                        )}
                    </div>

                    <div className="row">
                        {batches.length > 0 && (
                            <select
                                value={currentBatchObj ? String(currentBatchObj.batch_id) : ""}
                                onChange={handleQuickBatchSelect}
                                aria-label="Quick select saved batch"
                                style={{ maxWidth: "290px", margin: 0 }}
                            >
                                <option value="">-- Quick switch saved batch --</option>
                                {batches.map((b) => (
                                    <option key={b.batch_id} value={b.batch_id}>
                                        {b.branch} - Sem {b.semester} - Sec {b.section} ({b.student_count} students)
                                    </option>
                                ))}
                            </select>
                        )}

                        {batchReady && (
                            <button
                                type="button"
                                onClick={handleAutoGenerate}
                                disabled={generating}
                                style={{ background: "#059669" }}
                            >
                                {generating ? "Generating..." : "Auto-Generate Draft"}
                            </button>
                        )}
                    </div>
                </div>

                <div className="form-grid">
                    <BatchFields
                        value={batch}
                        onChange={setBatch}
                        batches={batches}
                    />
                </div>

                {!batchReady && (
                    <p className="muted">
                        Enter a branch and a section, and choose a semester to see or build its timetable.
                    </p>
                )}
            </div>

            <div className="no-print">
                <BreaksPanel
                    onLogout={onLogout}
                    onSaved={() => { fetchEntries(); loadLists(); }}
                />
            </div>

            <div className="panel no-print">
                <h3>{editId ? "Edit entry" : "Add to timetable"}</h3>

                <form onSubmit={handleSubmit}>
                    {editId ? (
                        <div className="form-grid">
                            <div>
                                <label htmlFor="edit-day">Day</label>
                                <select
                                    id="edit-day"
                                    value={selectedDays[0]}
                                    onChange={(e) => setSelectedDays([e.target.value])}
                                >
                                    {DAYS.map((d) => (
                                        <option key={d} value={d}>{d}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    ) : (
                        <div>
                            <label>Days (tick every day this entry repeats)</label>

                            <p className="muted">
                                Adding to: {selectedDays.length > 0 ? selectedDays.join(", ") : "no day chosen yet"}
                            </p>

                            <div className="checks">
                                {DAYS.map((d) => (
                                    <label key={d} className="check">
                                        <input
                                            type="checkbox"
                                            checked={selectedDays.includes(d)}
                                            onChange={() => toggleDay(d)}
                                        />
                                        {d}
                                    </label>
                                ))}

                                <button
                                    type="button"
                                    className="tab small"
                                    onClick={() => setSelectedDays([...DAYS])}
                                >
                                    All days
                                </button>

                                <button
                                    type="button"
                                    className="tab small"
                                    onClick={() => setSelectedDays([])}
                                >
                                    Clear
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="form-grid">
                        <div>
                            <label htmlFor="type">Type</label>
                            <select
                                id="type"
                                value={form.entry_type}
                                onChange={(e) => handleType(e.target.value)}
                            >
                                {TYPES.map((t) => (
                                    <option key={t.value} value={t.value}>{t.label}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="start">
                                Starts ({formatAmPm(form.start_time)})
                            </label>
                            <input
                                id="start"
                                type="time"
                                min="09:00"
                                max="16:00"
                                value={form.start_time}
                                onChange={(e) => handleStart(e.target.value)}
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="end">
                                Ends ({formatAmPm(form.end_time)})
                            </label>
                            <input
                                id="end"
                                type="time"
                                min="09:00"
                                max="16:00"
                                value={form.end_time}
                                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                                required
                            />
                        </div>

                        {needsDetails && (
                            <>
                                <div>
                                    <label htmlFor="subject">Subject</label>
                                    <input
                                        id="subject"
                                        type="text"
                                        list="subject-list"
                                        placeholder="Enter a subject"
                                        value={form.subject_name}
                                        onChange={(e) => setForm({ ...form, subject_name: e.target.value })}
                                        required
                                    />
                                    <datalist id="subject-list">
                                        {subjectSuggestions.map((s) => (
                                            <option key={s.subject_id} value={s.subject_name} />
                                        ))}
                                    </datalist>
                                </div>

                                <div>
                                    <label htmlFor="teacher">
                                        Teacher {matchedTeachers.length > 0 && `(${matchedTeachers.length} assigned)`}
                                    </label>
                                    <input
                                        id="teacher"
                                        type="text"
                                        list="teacher-list"
                                        placeholder={
                                            matchedTeachers.length > 0
                                                ? `Suggested: ${matchedTeachers[0].name}`
                                                : "Enter a teacher name"
                                        }
                                        value={form.teacher_name}
                                        onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
                                        required
                                    />
                                    <datalist id="teacher-list">
                                        {matchedTeachers.map((t) => (
                                            <option key={t.teacher_id} value={t.name}>
                                                ★ Assigned to {form.subject_name}
                                            </option>
                                        ))}
                                        {otherTeachers.map((t) => (
                                            <option key={t.teacher_id} value={t.name} />
                                        ))}
                                    </datalist>
                                </div>

                                <div>
                                    <label htmlFor="room">
                                        Room (Batch: {enrolledStudents} students)
                                    </label>
                                    <select
                                        id="room"
                                        value={form.room_id}
                                        onChange={(e) => setForm({ ...form, room_id: e.target.value })}
                                        required
                                    >
                                        <option value="">
                                            {roomOptions.length === 0
                                                ? `No ${wantedRoom.toLowerCase()}s added yet`
                                                : "Choose a room"}
                                        </option>
                                        {roomOptions.map((r) => {
                                            const freeSeats = r.capacity - enrolledStudents;
                                            const label = freeSeats >= 0
                                                ? `${r.room_number} (${enrolledStudents}/${r.capacity} students • ${freeSeats} free)`
                                                : `${r.room_number} (${enrolledStudents}/${r.capacity} • Overfull by ${Math.abs(freeSeats)}!)`;
                                            return (
                                                <option key={r.room_id} value={r.room_id}>
                                                    {label}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>
                            </>
                        )}
                    </div>

                    {form.entry_type === "LAB" && (
                        <p className="muted">
                            Lab duration is flexible (1.5 to 4 hours). If an interval/lunch falls inside, it is automatically handled—you can also adjust the end time manually.
                        </p>
                    )}

                    <button type="submit">
                        {editId
                            ? "Update entry"
                            : selectedDays.length > 1
                                ? "Add to " + selectedDays.length + " days"
                                : "Add to timetable"}
                    </button>

                    {editId ? (
                        <button type="button" className="tab" onClick={() => resetForm()}>
                            Cancel
                        </button>
                    ) : (
                        <button type="button" className="tab" onClick={() => resetForm()}>
                            Reset Time (09:00 AM)
                        </button>
                    )}
                </form>
            </div>

            <div className="row no-print" style={{ justifyContent: "space-between", margin: "20px 0 10px" }}>
                <div>
                    <button
                        type="button"
                        className={viewMode === "day" ? "tab active" : "tab"}
                        onClick={() => setViewMode("day")}
                    >
                        Day View
                    </button>
                    <button
                        type="button"
                        className={viewMode === "week" ? "tab active" : "tab"}
                        onClick={() => setViewMode("week")}
                    >
                        Full Week Grid
                    </button>
                </div>

                {batchReady && (
                    <div>
                        <button
                            type="button"
                            className="tab"
                            onClick={handleExportCsv}
                        >
                            Download CSV
                        </button>
                        <button
                            type="button"
                            className="tab"
                            onClick={() => {
                                setViewMode("week");
                                setTimeout(() => window.print(), 100);
                            }}
                        >
                            Print / Save PDF
                        </button>
                        <button
                            type="button"
                            className="danger"
                            onClick={handleClearBatch}
                        >
                            Clear Batch
                        </button>
                    </div>
                )}
            </div>

            {viewMode === "day" ? (
                <>
                    <div className="tabs no-print">
                        {DAYS.map((d) => {
                            const count = entries.filter((en) => en.day === d && !en.is_break).length;
                            return (
                                <button
                                    key={d}
                                    className={day === d ? "tab active" : "tab"}
                                    onClick={() => handleTab(d)}
                                >
                                    {d} ({count})
                                </button>
                            );
                        })}
                    </div>

                    <div className="panel">
                        <div className="row" style={{ justifyContent: "space-between", marginBottom: "12px" }}>
                            <h3>{day}</h3>

                            {classCount > 0 && (
                                <div className="row no-print">
                                    <select
                                        value={cloneTargetDay}
                                        onChange={(e) => setCloneTargetDay(e.target.value)}
                                        aria-label="Target day to copy schedule"
                                        style={{ maxWidth: "180px", margin: 0 }}
                                    >
                                        <option value="">Copy {day} to...</option>
                                        {DAYS.filter((d) => d !== day).map((d) => (
                                            <option key={d} value={d}>{d}</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        className="tab"
                                        onClick={handleCloneDay}
                                    >
                                        Copy
                                    </button>
                                </div>
                            )}
                        </div>

                        {classCount === 0 && (
                            <p className="muted">No classes on {day} yet.</p>
                        )}

                        {dayEntries.map((en) => (
                            <div
                                key={en.is_break ? "break-" + en.entry_type : en.timetable_id}
                                className={"entry type-" + en.entry_type}
                            >
                                <div className="entry-time">
                                    {formatAmPm(en.start_time)} to {formatAmPm(en.end_time)}
                                </div>

                                <div className="entry-title">
                                    {en.subject_name || LABELS[en.entry_type] || en.entry_type}
                                </div>

                                {en.is_break && (
                                    <div className="muted">Common for every day and every branch</div>
                                )}

                                {en.teacher_name && (
                                    <div className="muted">
                                        {en.teacher_name} • Room {en.room_number}
                                        {formatSeatStatus(en.student_count, en.room_capacity)}
                                    </div>
                                )}

                                {!en.is_break && (
                                    <>
                                        <button
                                            className="small"
                                            onClick={() => handleEdit(en)}
                                        >
                                            Edit
                                        </button>

                                        <button
                                            className="danger small"
                                            onClick={() => handleDelete(en.timetable_id)}
                                        >
                                            Remove
                                        </button>
                                    </>
                                )}
                            </div>
                        ))}
                    </div>
                </>
            ) : (
                <div className="panel print-area">
                    <h3 style={{ textAlign: "center", marginBottom: "14px" }}>
                        {batchReady
                            ? `${batch.branch.toUpperCase()} — Semester ${batch.semester} (Section ${batch.section.toUpperCase()}) Weekly Timetable`
                            : "Weekly Timetable"}
                    </h3>

                    {!batchReady ? (
                        <p className="muted">Select a branch, semester, and section above to view the weekly grid.</p>
                    ) : (
                        <div className="week-grid">
                            {DAYS.map((d) => {
                                const list = entries.filter((en) => en.day === d);
                                return (
                                    <div key={d} className="week-col">
                                        <div className="week-col-header">{d}</div>
                                        {list.length === 0 ? (
                                            <p className="muted" style={{ padding: "8px", fontSize: "13px" }}>
                                                No entries
                                            </p>
                                        ) : (
                                            list.map((en) => (
                                                <div
                                                    key={en.is_break ? "w-brk-" + d + "-" + en.entry_type : "w-" + en.timetable_id}
                                                    className={"entry week-card type-" + en.entry_type}
                                                >
                                                    <div className="entry-time">
                                                        {formatAmPm(en.start_time)} - {formatAmPm(en.end_time)}
                                                    </div>
                                                    <div className="entry-title">
                                                        {en.subject_name || LABELS[en.entry_type] || en.entry_type}
                                                    </div>
                                                    {en.teacher_name && (
                                                        <div className="muted" style={{ fontSize: "12px" }}>
                                                            {en.teacher_name} • {en.room_number} ({en.student_count}/{en.room_capacity} seats)
                                                        </div>
                                                    )}
                                                    {!en.is_break && (
                                                        <div className="no-print">
                                                            <button
                                                                className="small"
                                                                onClick={() => handleEdit(en)}
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                className="danger small"
                                                                onClick={() => handleDelete(en.timetable_id)}
                                                            >
                                                                ×
                                                            </button>
                                                        </div>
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
            )}
        </div>
    );
}

export default TimetableView;