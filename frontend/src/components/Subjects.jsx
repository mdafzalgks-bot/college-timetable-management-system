import React, { useEffect, useState } from "react";
import { getApi } from "../api";

function Subjects({ onLogout }) {

    const [subjects, setSubjects] = useState([]);

    const [editId, setEditId] = useState(null);
    const [editName, setEditName] = useState("");

    const handleError = (error, fallback) => {

        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }

    };

    const fetchSubjects = async () => {

        try {

            const response = await getApi().get("/subjects");
            setSubjects(response.data);

        } catch (error) {

            handleError(error, "Unable to load subjects");

        }

    };

    useEffect(() => {

        fetchSubjects();

    }, []);

    const startRename = (subject) => {

        setEditId(subject.subject_id);
        setEditName(subject.subject_name);

    };

    const cancelRename = () => {

        setEditId(null);
        setEditName("");

    };

    const saveRename = async () => {

        if (!editName.trim()) {
            alert("Subject name cannot be empty");
            return;
        }

        try {

            await getApi().put(`/subjects/${editId}`, { name: editName.trim() });

            cancelRename();
            fetchSubjects();

        } catch (error) {

            handleError(error, "Could not rename subject");

        }

    };

    const handleDelete = async (id) => {

        if (!window.confirm("Delete this subject?")) return;

        try {

            await getApi().delete(`/subjects/${id}`);

            fetchSubjects();

        } catch (error) {

            handleError(error, "Could not delete subject");

        }

    };

    return (

        <div className="panel">

            <h3>All subjects</h3>

            <p className="muted">
                New subjects are created when you type them in the timetable form or the teacher form.
                Fix a spelling mistake here once, and it changes everywhere.
            </p>

            {subjects.length === 0 ? (

                <p className="muted">No subjects yet.</p>

            ) : (

                <table>

                    <thead>
                        <tr>
                            <th>Subject</th>
                            <th>Branch</th>
                            <th>Semester</th>
                            <th>Actions</th>
                        </tr>
                    </thead>

                    <tbody>

                        {subjects.map((subject) => (

                            <tr key={subject.subject_id}>

                                <td>

                                    {editId === subject.subject_id ? (

                                        <input
                                            type="text"
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                            aria-label="New subject name"
                                        />

                                    ) : (

                                        subject.subject_name

                                    )}

                                </td>

                                <td>{subject.branch}</td>
                                <td>{subject.semester}</td>

                                <td>

                                    {editId === subject.subject_id ? (

                                        <>
                                            <button onClick={saveRename}>Save</button>
                                            <button className="tab" onClick={cancelRename}>Cancel</button>
                                        </>

                                    ) : (

                                        <>
                                            <button onClick={() => startRename(subject)}>Rename</button>
                                            <button
                                                className="danger"
                                                onClick={() => handleDelete(subject.subject_id)}
                                            >
                                                Delete
                                            </button>
                                        </>

                                    )}

                                </td>

                            </tr>

                        ))}

                    </tbody>

                </table>

            )}

        </div>

    );

}

export default Subjects;