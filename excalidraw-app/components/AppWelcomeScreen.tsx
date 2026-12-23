import { WelcomeScreen } from "@excalidraw/excalidraw/index";
import React from "react";

import { demo } from "../drive/storage";

import "./AppWelcomeScreen.css";

export const AppWelcomeScreen = ({
  openDrive,
  signedIn,
  startDrawing,
}: {
  openDrive?: () => void;
  signedIn: boolean;
  startDrawing: () => void;
}) => (
  <WelcomeScreen>
    <WelcomeScreen.Center>
      <div className="dp-welcome">
        <div className="dp-brand excalifont">
          <svg
            width="52"
            height="52"
            viewBox="0 0 52 52"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="2"
              width="48"
              height="48"
              rx="15"
              fill="currentColor"
              transform="rotate(-5 26 26)"
            />
            <path
              d="M12 35c8-1 16-9 13-11-4-3-11 15 2 11l10-2M20 23l11-11 7 7-10 10-10 3zM29 15l6 6"
              stroke="#221e39"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          DrawingPro
        </div>
        <h1 className="excalifont">What’s on your mind?</h1>
        <p>
          {openDrive
            ? "Draw diagrams, save automatically to Google Drive and share a view-only link."
            : "Start a sketch right here in your browser."}
        </p>
        {openDrive && (
          <button className="dp-continue" onClick={openDrive}>
            {signedIn
              ? "Open my drawings"
              : demo
              ? "Try Drive demo"
              : "Continue with Google"}
            <span aria-hidden="true"> →</span>
          </button>
        )}
        <button className="dp-start" onClick={startDrawing}>
          Start drawing
        </button>
        <a className="dp-about" href="/about/">
          About DrawingPro ↗
        </a>
      </div>
    </WelcomeScreen.Center>
  </WelcomeScreen>
);
