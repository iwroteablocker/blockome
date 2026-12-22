/** Admin page entry. */

import { render } from "preact";
import "../ui/tokens.css";
import { loadFont } from "../ui/font";
import { App } from "./App";
import "./admin.css";

loadFont();
const root = document.getElementById("app");
if (root) render(<App />, root);
