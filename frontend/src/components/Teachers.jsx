import React, { useEffect, useState } from "react";
import { getApi, SEMESTERS } from "../api";

const emptyDraft = { branch: "", semester: "", name: "" };

function Teachers({ onLogout }) {

    const [teachers, setTeachers] = useState([]);
    const [subjectList, setSubjectList] = useState([]);

    const [name, setName] = useState("");
    const [mobile, setMobile] = useState("");
    const [email, setEmail] = useState("");

    // Subjects added to this teacher so far: [{ name, branch, semester }]
    const [subs, setSubs] = useState([]);

    // The three boxes used to add one more subject
    const [draft, setDraft] = useState(emptyDraft);

    const [editId, setEditId] = useState(null);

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

        } catch (error) {

            handleError(error, "Unable to load teachers");

        }

    };

    useEffect(() => {

        loadAll();

    }, []);

    // Suggestions while typing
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

        // Keep branch and semester, so the next subject of the same branch is quick to add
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

        window.scrollTo({ top: 0, behavior: "smooth" });

    };

    const handleDelete = async (id) => {

        if (!window.confirm("Delete this teacher?")) return;

        try {

            await getApi().delete(`/teachers/${id}`);

            if (editId === id) resetForm();

            loadAll();

        } catch (error) {

            handleError(error, "Could not delete teacher");

        }

    };

    return (

        <div>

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

        </div>

    );

}

export default Teachers;