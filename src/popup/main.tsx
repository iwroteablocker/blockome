/** Popup entry. */

import { render } from "preact";
import "../ui/tokens.css";
import "../ui/controls.css";
import "./popup.css";
import { loadFont } from "../ui/font";
import { Popup } from "./Popup";

loadFont();
const root = document.getElementById("app");
if (root) render(<Popup />, root);
