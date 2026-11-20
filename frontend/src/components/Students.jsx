import React, { useEffect, useState } from "react";
import { getApi } from "../api";
import BatchFields from "./BatchFields";

const emptyBatch = { branch: "", semester: "", section: "" };

function Students({ onLogout }) {

    const [students, setStudents] = useState([]);
    const [batches, setBatches] = useState([]);

    const [filterBranch, setFilterBranch] = useState("");

    const [name, setName] = useState("");
    const [rollNumber, setRollNumber] = useState("");
    const [department, setDepartment] = useState("");
    const [batch, setBatch] = useState(emptyBatch);

    const [editId, setEditId] = useState(null);

    const handleError = (error, fallback) => {

        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }

    };

    const loadBatches = async () => {

        try {

            const response = await getApi().get("/options");
            setBatches(response.data.batches);

        } catch (error) {

            handleError(error, "Unable to load branches");

        }

    };

    const fetchStudents = async () => {

        try {

            const response = await getApi().get("/students", {
                params: filterBranch ? { branch: filterBranch } : {}
            });

            setStudents(response.data);

        } catch (error) {

            handleError(error, "Unable to load students");

        }

    };

    useEffect(() => {

        loadBatches();

    }, []);

    // Reload the list when the filter changes
    useEffect(() => {

        fetchStudents();

    }, [filterBranch]);

    const branches = [...new Set(batches.map((b) => b.branch))];

    const resetForm = () => {

        setName("");
        setRollNumber("");
        setDepartment("");
        setBatch(emptyBatch);
        setEditId(null);

    };

    const handleSubmit = async (e) => {

        e.preventDefault();

        const student = {
            name: name.trim(),
            roll_number: rollNumber.trim(),
            department: department.trim(),
            branch: batch.branch.trim(),
            semester: Number(batch.semester),
            section: batch.section.trim()
        };

        try {

            if (editId) {

                await getApi().put(`/students/${editId}`, student);
                alert("Student updated");

            } else {

                await getApi().post("/students", student);
                alert("Student added");

            }

            resetForm();
            fetchStudents();
            loadBatches();

        } catch (error) {

            handleError(error, "Could not save student");

        }

    };

    const handleEdit = (student) => {

        setEditId(student.student_id);
        setName(student.name);
        setRollNumber(student.roll_number);
        setDepartment(student.department);

        setBatch({
            branch: student.branch,
            semester: String(student.semester),
            section: student.section
        });

        window.scrollTo({ top: 0, behavior: "smooth" });

    };

    const handleDelete = async (id) => {

        if (!window.confirm("Delete this student?")) return;

        try {

            await getApi().delete(`/students/${id}`);

            if (editId === id) resetForm();

            fetchStudents();

        } catch (error) {

            handleError(error, "Could not delete student");

        }

    };

    return (

        <div>

            <div className="panel">

                <h3>{editId ? "Edit student" : "Add a student"}</h3>

                <form onSubmit={handleSubmit}>

                    <div className="form-grid">

                        <div>
                            <label htmlFor="s-name">Name</label>
                            <input
                                id="s-name"
                                type="text"
                                placeholder="Student name"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="s-roll">Roll number</label>
                            <input
                                id="s-roll"
                                type="text"
                                placeholder="Roll number"
                                value={rollNumber}
                                onChange={(e) => setRollNumber(e.target.value)}
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="s-dept">Department</label>
                            <input
                                id="s-dept"
                                type="text"
                                placeholder="For example, CSE"
                                value={department}
                                onChange={(e) => setDepartment(e.target.value)}
                                required
                            />
                        </div>

                        <BatchFields
                            value={batch}
                            onChange={setBatch}
                            batches={batches}
                        />

                    </div>

                    <button type="submit">
                        {editId ? "Update student" : "Add student"}
                    </button>

                    {editId && (
                        <button type="button" className="tab" onClick={resetForm}>
                            Cancel
                        </button>
                    )}

                </form>

            </div>

            <div className="panel">

                <div className="row">

                    <h3>All students</h3>

                    <select
                        value={filterBranch}
                        onChange={(e) => setFilterBranch(e.target.value)}
                        aria-label="Filter by branch"
                    >
                        <option value="">All branches</option>
                        {branches.map((b) => (
                            <option key={b} value={b}>{b}</option>
                        ))}
                    </select>

                </div>

                {students.length === 0 ? (

                    <p className="muted">No students yet. Add one above.</p>

                ) : (

                    <table>

                        <thead>
                            <tr>
                                <th>Roll number</th>
                                <th>Name</th>
                                <th>Department</th>
                                <th>Branch</th>
                                <th>Semester</th>
                                <th>Section</th>
                                <th>Actions</th>
                            </tr>
                        </thead>

                        <tbody>

                            {students.map((student) => (

                                <tr key={student.student_id}>

                                    <td>{student.roll_number}</td>
                                    <td>{student.name}</td>
                                    <td>{student.department}</td>
                                    <td>{student.branch}</td>
                                    <td>{student.semester}</td>
                                    <td>{student.section}</td>

                                    <td>
                                        <button onClick={() => handleEdit(student)}>
                                            Edit
                                        </button>

                                        <button
                                            className="danger"
                                            onClick={() => handleDelete(student.student_id)}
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

export default Students;