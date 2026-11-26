import React, { useEffect, useState } from "react";
import { getApi, SEMESTERS, DAYS } from "../api";

const emptyDraft = { branch: "", semester: "", name: "" };

function formatAmPm(time24) {
    if (!time24 || !time24.includes(":")) return "";
    let [h, m] = time24.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function Teachers({ onLogout }) {
    // Sub-tabs inside Teachers: "directory" | "schedule" | "leave"
    const [activeSubTab, setActiveSubTab] = useState("directory");

    const [teachers, setTeachers] = useState([]);
    const [subjectList, setSubjectList] = useState([]);

    const [name, setName] = useState("");
    const [mobile, setMobile] = useState("");
    const [email, setEmail] = useState("");
    const [subs, setSubs] = useState([]);
    const [draft, setDraft] = useState(emptyDraft);
    const [editId, setEditId] = useState(null);

    // State for "Teachers Schedule" sub-tab
    const [scheduleTeacherId, setScheduleTeacherId] = useState("");
    const [scheduleData, setScheduleData] = useState(null);

    // State for "Leave / Proxy" sub-tab
    const [leaveTeacherId, setLeaveTeacherId] = useState("");
    const [leaveDay, setLeaveDay] = useState("Monday");
    const [leaveScheduleData, setLeaveScheduleData] = useState(null);
    const [proxyChoices, setProxyChoices] = useState({});

    const handleError = (error, fallback) => {
        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }
    };

    const loadAll = async () => {
        try {
            const api = getApi();
            const [t, s] = await Promise.all([
                api.get("/teachers"),
                api.get("/subjects")
            ]);
            setTeachers(t.data);
            setSubjectList(s.data);

            if (t.data.length > 0) {
                setScheduleTeacherId((prev) => prev || String(t.data[0].teacher_id));
                setLeaveTeacherId((prev) => prev || String(t.data[0].teacher_id));
            }
        } catch (error) {
            handleError(error, "Unable to load teachers");
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    // Load schedule whenever scheduleTeacherId changes
    const fetchTeacherSchedule = async (tId, setter) => {
        if (!tId) {
            setter(null);
            return;
        }
        try {
            const response = await getApi().get(`/teachers/${tId}/timetable`);
            setter(response.data);
        } catch (error) {
            handleError(error, "Unable to load teacher schedule");
        }
    };

    useEffect(() => {
        if (activeSubTab === "schedule" && scheduleTeacherId) {
            fetchTeacherSchedule(scheduleTeacherId, setScheduleData);
        }
    }, [activeSubTab, scheduleTeacherId]);

    useEffect(() => {
        if (activeSubTab === "leave" && leaveTeacherId) {
            setProxyChoices({});
            fetchTeacherSchedule(leaveTeacherId, setLeaveScheduleData);
        }
    }, [activeSubTab, leaveTeacherId]);

    const branchSuggestions = [...new Set(subjectList.map((s) => s.branch))];

    const subjectSuggestions = subjectList.filter(
        (s) =>
            s.branch.toLowerCase() === draft.branch.trim().toLowerCase() &&
            String(s.semester) === String(draft.semester)
    );

    const addSubject = () => {
        const subjectName = draft.name.trim();
        const branch = draft.branch.trim();

        if (!subjectName || !branch || !draft.semester) {
            alert("Enter a branch, choose a semester and enter a subject name");
            return;
        }

        const exists = subs.some(
            (s) =>
                s.name.toLowerCase() === subjectName.toLowerCase() &&
                s.branch.toLowerCase() === branch.toLowerCase() &&
                String(s.semester) === String(draft.semester)
        );

        if (exists) {
            alert("This subject is already added");
            return;
        }

        setSubs([...subs, { name: subjectName, branch, semester: Number(draft.semester) }]);
        setDraft({ ...draft, name: "" });
    };

    const removeSubject = (index) => {
        setSubs(subs.filter((_, i) => i !== index));
    };

    const resetForm = () => {
        setName("");
        setMobile("");
        setEmail("");
        setSubs([]);
        setDraft(emptyDraft);
        setEditId(null);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const body = { name: name.trim(), mobile, email, subjects: subs };

        try {
            if (editId) {
                await getApi().put(`/teachers/${editId}`, body);
                alert("Teacher updated");
            } else {
                await getApi().post("/teachers", body);
                alert("Teacher added");
            }
            resetForm();
            loadAll();
        } catch (error) {
            handleError(error, "Could not save teacher");
        }
    };

    const handleEdit = (teacher) => {
        setEditId(teacher.teacher_id);
        setName(teacher.name);
        setMobile(teacher.mobile || "");
        setEmail(teacher.email || "");
        setSubs(
            teacher.subjects.map((s) => ({
                name: s.subject_name,
                branch: s.branch,
                semester: s.semester
            }))
        );
        setActiveSubTab("directory");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleDelete = async (id) => {
        if (!window.confirm("Delete this teacher?")) return;

        try {
            await getApi().delete(`/teachers/${id}`);
            if (editId === id) resetForm();
            if (String(scheduleTeacherId) === String(id)) {
                setScheduleTeacherId("");
                setScheduleData(null);
            }
            if (String(leaveTeacherId) === String(id)) {
                setLeaveTeacherId("");
                setLeaveScheduleData(null);
            }
            loadAll();
        } catch (error) {
            handleError(error, "Could not delete teacher");
        }
    };

    const openScheduleTabFor = (teacherId) => {
        setScheduleTeacherId(String(teacherId));
        setActiveSubTab("schedule");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const openLeaveTabFor = (teacherId) => {
        setLeaveTeacherId(String(teacherId));
        setProxyChoices({});
        setActiveSubTab("leave");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleAssignProxy = async (timetableId) => {
        const subId = proxyChoices[timetableId];
        if (!subId) {
            alert("Choose a substitute teacher first");
            return;
        }

        try {
            const res = await getApi().post("/timetable/proxy", {
                timetable_id: timetableId,
                substitute_teacher_id: Number(subId)
            });
            alert(res.data.message);
            setProxyChoices({});
            fetchTeacherSchedule(leaveTeacherId, setLeaveScheduleData);
        } catch (error) {
            handleError(error, "Could not assign substitute teacher");
        }
    };

    const leaveDayEntries = leaveScheduleData && leaveDay
        ? leaveScheduleData.entries.filter((en) => en.day === leaveDay)
        : [];

    return (
        <div>
            {/* Inner Sub-Navigation inside Teachers Tab */}
            <div className="tabs" style={{ marginBottom: "18px" }}>
                <button
                    type="button"
                    className={activeSubTab === "directory" ? "tab active" : "tab"}
                    onClick={() => setActiveSubTab("directory")}
                >
                    Manage Teachers ({teachers.length})
                </button>
                <button
                    type="button"
                    className={activeSubTab === "schedule" ? "tab active" : "tab"}
                    onClick={() => setActiveSubTab("schedule")}
                >
                    Teachers Schedule
                </button>
                <button
                    type="button"
                    className={activeSubTab === "leave" ? "tab active" : "tab"}
                    onClick={() => setActiveSubTab("leave")}
                >
                    Leave / Proxy
                </button>
            </div>

            {/* =========================================================
                SUB-TAB 1: MANAGE TEACHERS (Add, Edit, Delete, List)
               ========================================================= */}
            {activeSubTab === "directory" && (
                <>
                    <div className="panel">
                        <h3>{editId ? "Edit teacher" : "Add a teacher"}</h3>

                        <form onSubmit={handleSubmit}>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="t-name">Name</label>
                                    <input
                                        id="t-name"
                                        type="text"
                                        placeholder="Teacher name"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        required
                                    />
                                </div>

                                <div>
                                    <label htmlFor="t-mobile">Mobile</label>
                                    <input
                                        id="t-mobile"
                                        type="text"
                                        placeholder="Mobile number"
                                        value={mobile}
                                        onChange={(e) => setMobile(e.target.value)}
                                    />
                                </div>

                                <div>
                                    <label htmlFor="t-email">Email</label>
                                    <input
                                        id="t-email"
                                        type="email"
                                        placeholder="Email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                    />
                                </div>
                            </div>

                            <h4>Subjects this teacher can teach</h4>

                            <div className="form-grid">
                                <div>
                                    <label htmlFor="d-branch">Branch</label>
                                    <input
                                        id="d-branch"
                                        type="text"
                                        list="d-branch-list"
                                        placeholder="Enter a branch"
                                        value={draft.branch}
                                        onChange={(e) => setDraft({ ...draft, branch: e.target.value })}
                                    />
                                    <datalist id="d-branch-list">
                                        {branchSuggestions.map((b) => (
                                            <option key={b} value={b} />
                                        ))}
                                    </datalist>
                                </div>

                                <div>
                                    <label htmlFor="d-semester">Semester</label>
                                    <select
                                        id="d-semester"
                                        value={draft.semester}
                                        onChange={(e) => setDraft({ ...draft, semester: e.target.value })}
                                    >
                                        <option value="">Choose a semester</option>
                                        {SEMESTERS.map((n) => (
                                            <option key={n} value={n}>Semester {n}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label htmlFor="d-subject">Subject</label>
                                    <input
                                        id="d-subject"
                                        type="text"
                                        list="d-subject-list"
                                        placeholder="Enter a subject"
                                        value={draft.name}
                                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                                    />
                                    <datalist id="d-subject-list">
                                        {subjectSuggestions.map((s) => (
                                            <option key={s.subject_id} value={s.subject_name} />
                                        ))}
                                    </datalist>
                                </div>
                            </div>

                            <button type="button" className="tab" onClick={addSubject}>
                                Add this subject
                            </button>

                            {subs.length === 0 ? (
                                <p className="muted">No subjects added yet.</p>
                            ) : (
                                <div className="chips">
                                    {subs.map((s, index) => (
                                        <span key={index} className="chip">
                                            {s.name}, {s.branch}, Sem {s.semester}
                                            <button
                                                type="button"
                                                onClick={() => removeSubject(index)}
                                                aria-label={"Remove " + s.name}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}

                            <button type="submit">
                                {editId ? "Update teacher" : "Add teacher"}
                            </button>

                            {editId && (
                                <button type="button" className="tab" onClick={resetForm}>
                                    Cancel
                                </button>
                            )}
                        </form>
                    </div>

                    <div className="panel">
                        <h3>All teachers</h3>

                        {teachers.length === 0 ? (
                            <p className="muted">
                                No teachers yet. Add one above, or type a new name in the timetable form.
                            </p>
                        ) : (
                            <table>
                                <thead>
                                    <tr>
                                        <th>Name</th>
                                        <th>Mobile</th>
                                        <th>Email</th>
                                        <th>Subjects</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>

                                <tbody>
                                    {teachers.map((teacher) => (
                                        <tr key={teacher.teacher_id}>
                                            <td>{teacher.name}</td>
                                            <td>{teacher.mobile}</td>
                                            <td>{teacher.email}</td>

                                            <td>
                                                {teacher.subjects.map((s) => (
                                                    <div key={s.subject_id} className="entry-line">
                                                        {s.subject_name} ({s.branch}, Sem {s.semester})
                                                    </div>
                                                ))}
                                            </td>

                                            <td>
                                                <button
                                                    className="tab"
                                                    onClick={() => openScheduleTabFor(teacher.teacher_id)}
                                                >
                                                    Schedule
                                                </button>

                                                <button
                                                    className="tab"
                                                    onClick={() => openLeaveTabFor(teacher.teacher_id)}
                                                >
                                                    Leave
                                                </button>

                                                <button onClick={() => handleEdit(teacher)}>
                                                    Edit
                                                </button>

                                                <button
                                                    className="danger"
                                                    onClick={() => handleDelete(teacher.teacher_id)}
                                                >
                                                    Delete
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </>
            )}

            {/* =========================================================
                SUB-TAB 2: TEACHERS SCHEDULE (Separate Weekly Schedule View)
               ========================================================= */}
            {activeSubTab === "schedule" && (
                <div className="panel">
                    <div className="row" style={{ justifyContent: "space-between", marginBottom: "16px" }}>
                        <div>
                            <h3 style={{ margin: 0 }}>Teachers Weekly Schedule & Workload</h3>
                            {scheduleData && (
                                <p className="muted">
                                    Total Classes: <strong>{scheduleData.total_classes}</strong> | Total Workload: <strong>{scheduleData.total_hours} hrs/week</strong>
                                </p>
                            )}
                        </div>

                        <div style={{ minWidth: "240px" }}>
                            <label htmlFor="sched-teacher-select">Select Teacher</label>
                            <select
                                id="sched-teacher-select"
                                value={scheduleTeacherId}
                                onChange={(e) => setScheduleTeacherId(e.target.value)}
                                style={{ margin: 0 }}
                            >
                                {teachers.length === 0 ? (
                                    <option value="">No teachers available</option>
                                ) : (
                                    teachers.map((t) => (
                                        <option key={t.teacher_id} value={t.teacher_id}>
                                            {t.name}
                                        </option>
                                    ))
                                )}
                            </select>
                        </div>
                    </div>

                    {!scheduleData ? (
                        <p className="muted">Select a teacher to view their weekly schedule.</p>
                    ) : scheduleData.entries.length === 0 ? (
                        <p className="muted">No classes assigned to {scheduleData.teacher.name} yet.</p>
                    ) : (
                        <div className="week-grid">
                            {DAYS.map((d) => {
                                const dayList = scheduleData.entries.filter((en) => en.day === d);
                                return (
                                    <div key={d} className="week-col">
                                        <div className="week-col-header">{d}</div>
                                        {dayList.length === 0 ? (
                                            <p className="muted" style={{ padding: "8px", fontSize: "13px" }}>
                                                Free day
                                            </p>
                                        ) : (
                                            dayList.map((en) => (
                                                <div
                                                    key={en.timetable_id}
                                                    className={"entry week-card type-" + en.entry_type}
                                                >
                                                    <div className="entry-time">
                                                        {formatAmPm(en.start_time)} - {formatAmPm(en.end_time)}
                                                    </div>
                                                    <div className="entry-title">
                                                        {en.subject_name}
                                                    </div>
                                                    <div className="muted" style={{ fontSize: "12px" }}>
                                                        {en.branch} • Sem {en.semester} • Sec {en.section}
                                                    </div>
                                                    <div className="muted" style={{ fontSize: "12px" }}>
                                                        Room: {en.room_number}
                                                    </div>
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

            {/* =========================================================
                SUB-TAB 3: LEAVE / PROXY (Dedicated Tab for Absent Teachers)
               ========================================================= */}
            {activeSubTab === "leave" && (
                <div className="panel" style={{ borderColor: "#fdba74", background: "#fffaf5" }}>
                    <h3 style={{ color: "#9a3412", marginBottom: "6px" }}>
                        Teacher Leave & Proxy Assignment
                    </h3>
                    <p className="muted" style={{ marginBottom: "16px" }}>
                        Select the teacher who is on leave and the day—their scheduled classes will appear below so you can assign a substitute teacher.
                    </p>

                    <div className="form-grid" style={{ marginBottom: "18px" }}>
                        <div>
                            <label htmlFor="leave-teacher-select">Teacher on Leave</label>
                            <select
                                id="leave-teacher-select"
                                value={leaveTeacherId}
                                onChange={(e) => setLeaveTeacherId(e.target.value)}
                            >
                                {teachers.length === 0 ? (
                                    <option value="">No teachers available</option>
                                ) : (
                                    teachers.map((t) => (
                                        <option key={t.teacher_id} value={t.teacher_id}>
                                            {t.name}
                                        </option>
                                    ))
                                )}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="leave-day-select">Leave Day</label>
                            <select
                                id="leave-day-select"
                                value={leaveDay}
                                onChange={(e) => setLeaveDay(e.target.value)}
                            >
                                {DAYS.map((d) => (
                                    <option key={d} value={d}>{d}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {!leaveScheduleData ? (
                        <p className="muted">Select a teacher above to view their classes.</p>
                    ) : leaveDayEntries.length === 0 ? (
                        <div style={{ background: "#ffffff", padding: "14px", borderRadius: "8px", border: "1px solid #fed7aa" }}>
                            <p className="muted" style={{ margin: 0 }}>
                                <strong>{leaveScheduleData.teacher.name}</strong> has no scheduled classes on <strong>{leaveDay}</strong>. No proxy needed!
                            </p>
                        </div>
                    ) : (
                        <div style={{ background: "#ffffff", padding: "14px", borderRadius: "10px", border: "1px solid #fed7aa" }}>
                            <h4 style={{ margin: "0 0 10px", color: "#9a3412" }}>
                                Classes of {leaveScheduleData.teacher.name} on {leaveDay} ({leaveDayEntries.length})
                            </h4>

                            {leaveDayEntries.map((en) => (
                                <div
                                    key={en.timetable_id}
                                    className="row"
                                    style={{ justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid #ffedd5" }}
                                >
                                    <div>
                                        <strong>{formatAmPm(en.start_time)} - {formatAmPm(en.end_time)}</strong>
                                        {" — "}
                                        <span>{en.subject_name}</span>
                                        <div className="muted" style={{ fontSize: "13px" }}>
                                            {en.branch} • Semester {en.semester} • Section {en.section} • Room {en.room_number}
                                        </div>
                                    </div>

                                    <div className="row">
                                        <select
                                            value={proxyChoices[en.timetable_id] || ""}
                                            onChange={(e) => setProxyChoices({ ...proxyChoices, [en.timetable_id]: e.target.value })}
                                            style={{ maxWidth: "220px", margin: 0 }}
                                        >
                                            <option value="">Choose substitute teacher...</option>
                                            {teachers
                                                .filter((t) => String(t.teacher_id) !== String(leaveTeacherId))
                                                .map((t) => (
                                                    <option key={t.teacher_id} value={t.teacher_id}>
                                                        {t.name}
                                                    </option>
                                                ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={() => handleAssignProxy(en.timetable_id)}
                                        >
                                            Assign Proxy
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default Teachers;