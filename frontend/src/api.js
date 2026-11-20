import axios from "axios";

export const BASE_URL = "http://127.0.0.1:5000";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

// Creates an axios instance that sends the saved login token with every request
export function getApi() {
    const token = sessionStorage.getItem("token");

    return axios.create({
        baseURL: BASE_URL,
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
}