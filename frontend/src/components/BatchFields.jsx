import React from "react";
import { SEMESTERS } from "../api";

// Three fields: Branch (type), Semester (choose 1 to 8), Section (type).
// "batches" is used only for the suggestion lists while typing.
function BatchFields({ value, onChange, batches }) {

    const branches = [...new Set(batches.map((b) => b.branch))];
    const sections = [...new Set(batches.map((b) => b.section))];

    const set = (field, newValue) => {

        onChange({ ...value, [field]: newValue });

    };

    return (

        <>

            <div>

                <label htmlFor="bf-branch">Branch</label>

                <input
                    id="bf-branch"
                    type="text"
                    list="branch-list"
                    placeholder="Enter a branch"
                    value={value.branch}
                    onChange={(e) => set("branch", e.target.value)}
                    required
                />

                <datalist id="branch-list">
                    {branches.map((b) => (
                        <option key={b} value={b} />
                    ))}
                </datalist>

            </div>

            <div>

                <label htmlFor="bf-semester">Semester</label>

                <select
                    id="bf-semester"
                    value={value.semester}
                    onChange={(e) => set("semester", e.target.value)}
                    required
                >

                    <option value="">Choose a semester</option>

                    {SEMESTERS.map((n) => (
                        <option key={n} value={n}>
                            Semester {n}
                        </option>
                    ))}

                </select>

            </div>

            <div>

                <label htmlFor="bf-section">Section</label>

                <input
                    id="bf-section"
                    type="text"
                    list="section-list"
                    placeholder="Enter a section"
                    value={value.section}
                    onChange={(e) => set("section", e.target.value)}
                    required
                />

                <datalist id="section-list">
                    {sections.map((s) => (
                        <option key={s} value={s} />
                    ))}
                </datalist>

            </div>

        </>

    );

}

export default BatchFields;