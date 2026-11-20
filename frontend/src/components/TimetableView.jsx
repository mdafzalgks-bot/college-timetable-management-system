import React, { useEffect, useState } from "react";
import { getApi, DAYS } from "../api";
import BatchFields from "./BatchFields";
import BreaksPanel from "./BreaksPanel";

// Interval and lunch are not here, they are set once in the break times box
const TYPES = [
    { value: "SUBJECT", label: "Class" },
    { value: "LAB", label: "Lab (3 hours)" },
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

    const [h, m] = time.split(":").map(Number);

    return h * 60 + m;

}

function toTime(value) {

    return (
        String(Math.floor(value / 60)).padStart(2, "0") + ":" +
        String(value % 60).padStart(2, "0")
    );

}

// A lab gets 3 hours of lab time. An interval or lunch inside it is not counted,
// so the lab ends later. Example: starts 09:00, 30 minute interval inside, ends 12:30.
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

    return end > 23 * 60 + 59 ? start : toTime(end);

}

function TimetableView({ onLogout }) {

    const [batches, setBatches] = useState([]);
    const [teachers, setTeachers] = useState([]);
    const [subjects, setSubjects] = useState([]);
    const [rooms, setRooms] = useState([]);
    const [breaks, setBreaks] = useState([]);

    // Which branch, semester and section we are looking at
    const [batch, setBatch] = useState({ branch: "", semester: "", section: "" });

    const [entries, setEntries] = useState([]);

    // The day tab we are viewing
    const [day, setDay] = useState("Monday");

    // The days the form will add to (tick as many as you like)
    const [selectedDays, setSelectedDays] = useState(["Monday"]);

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

    // Loads the suggestion lists. Returns the batches so we can pick the first one.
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

    // On first load, open the branch that already has entries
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

    // Reload the timetable a moment after the branch, semester or section changes
    useEffect(() => {

        if (!batchReady) {
            setEntries([]);
            return;
        }

        const timer = setTimeout(fetchEntries, 300);

        return () => clearTimeout(timer);

    }, [batch]);

    const needsDetails = form.entry_type === "SUBJECT" || form.entry_type === "LAB";

    // Suggestions only: subjects of this branch and semester, and all teachers
    const subjectSuggestions = subjects.filter(
        (s) =>
            s.branch.toLowerCase() === batch.branch.trim().toLowerCase() &&
            String(s.semester) === String(batch.semester)
    );

    const wantedRoom = form.entry_type === "LAB" ? "LAB" : "CLASSROOM";
    const roomOptions = rooms.filter((r) => r.room_type === wantedRoom);

    const handleType = (value) => {

        setForm({
            ...form,
            entry_type: value,
            room_id: "",
            end_time: value === "LAB" ? labEnd(form.start_time, breaks) : form.end_time
        });

    };

    const handleStart = (value) => {

        setForm({
            ...form,
            start_time: value,
            end_time: form.entry_type === "LAB" ? labEnd(value, breaks) : form.end_time
        });

    };

    const toggleDay = (d) => {

        if (selectedDays.includes(d)) {
            setSelectedDays(selectedDays.filter((x) => x !== d));
        } else {
            setSelectedDays(DAYS.filter((x) => x === d || selectedDays.includes(x)));
        }

    };

    // Clicking a day tab also sets the day the form will add to
    const handleTab = (d) => {

        setDay(d);

        if (!editId) {
            setSelectedDays([d]);
        }

    };

    const resetForm = () => {

        setForm(emptyForm);
        setEditId(null);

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

            let response;

            if (editId) {
                response = await getApi().put(`/timetable/${editId}`, body);
            } else {
                response = await getApi().post("/timetable", body);
            }

            alert(response.data.message);

            resetForm();
            fetchEntries();
            loadLists();

        } catch (error) {

            handleError(error, "Could not save entry");

        }

    };

    const handleEdit = (en) => {

        setEditId(en.timetable_id);
        setSelectedDays([en.day]);
        setDay(en.day);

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

        } catch (error) {

            handleError(error, "Could not remove entry");

        }

    };

    const dayEntries = entries.filter((en) => en.day === day);
    const classCount = dayEntries.filter((en) => !en.is_break).length;

    return (

        <div>

            <div className="panel">

                <h3>Which timetable?</h3>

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

            <BreaksPanel
                onLogout={onLogout}
                onSaved={() => { fetchEntries(); loadLists(); }}
            />

            <div className="panel">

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
                            <label htmlFor="start">Starts</label>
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
                            <label htmlFor="end">Ends</label>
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
                                    <label htmlFor="teacher">Teacher</label>
                                    <input
                                        id="teacher"
                                        type="text"
                                        list="teacher-list"
                                        placeholder="Enter a teacher name"
                                        value={form.teacher_name}
                                        onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
                                        required
                                    />
                                    <datalist id="teacher-list">
                                        {teachers.map((t) => (
                                            <option key={t.teacher_id} value={t.name} />
                                        ))}
                                    </datalist>
                                </div>

                                <div>
                                    <label htmlFor="room">Room</label>
                                    <select
                                        id="room"
                                        value={form.room_id}
                                        onChange={(e) => setForm({ ...form, room_id: e.target.value })}
                                        required
                                    >
                                        <option value="">Choose a room</option>
                                        {roomOptions.map((r) => (
                                            <option key={r.room_id} value={r.room_id}>
                                                {r.room_number}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                            </>

                        )}

                    </div>

                    {form.entry_type === "LAB" && (
                        <p className="muted">
                            A lab gets 3 hours of lab time. An interval inside it is not counted, so the end time is set for you.
                        </p>
                    )}

                    <button type="submit">
                        {editId
                            ? "Update entry"
                            : selectedDays.length > 1
                                ? "Add to " + selectedDays.length + " days"
                                : "Add to timetable"}
                    </button>

                    {editId && (
                        <button type="button" className="tab" onClick={resetForm}>
                            Cancel
                        </button>
                    )}

                </form>

            </div>

            <div className="tabs">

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

                <h3>{day}</h3>

                {classCount === 0 && (
                    <p className="muted">No classes on {day} yet.</p>
                )}

                {dayEntries.map((en) => (

                    <div
                        key={en.is_break ? "break-" + en.entry_type : en.timetable_id}
                        className={"entry type-" + en.entry_type}
                    >

                        <div className="entry-time">
                            {en.start_time} to {en.end_time}
                        </div>

                        <div className="entry-title">
                            {en.subject_name || LABELS[en.entry_type] || en.entry_type}
                        </div>

                        {en.is_break && (
                            <div className="muted">Common for every day and every branch</div>
                        )}

                        {en.teacher_name && (
                            <div className="muted">
                                {en.teacher_name}, room {en.room_number}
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

        </div>

    );

}

export default TimetableView;