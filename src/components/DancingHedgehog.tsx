import React from 'react';

interface DancingHedgehogProps {
  className?: string;
  testId?: string;
}

export const DancingHedgehog: React.FC<DancingHedgehogProps> = ({
  className = 'h-44 w-56',
  testId = 'dancing-hedgehog-animation',
}) => (
  <div
    data-testid={testId}
    className={`relative mx-auto flex items-center justify-center select-none ${className}`}
    aria-label="Animated dancing hedgehog listening to music"
  >
    <svg
      viewBox="0 0 220 176"
      className="h-full w-full overflow-visible"
      role="img"
      aria-label="Dancing hedgehog"
    >
      {/* Subtle floor bounce shadow */}
      <ellipse
        cx="110"
        cy="160"
        rx="44"
        ry="8"
        fill="rgba(0,0,0,0.45)"
        className="hedgehog-shadow"
      />

      {/* Floating musical notes */}
      <g className="hedgehog-note-1" fill="var(--signal)">
        <path d="M40 52v-18l12-3v15.5a4 4 0 1 1-2.4-3.6V34.6l-7.2 1.8V52a4 4 0 1 1-2.4-3.6z" />
      </g>
      <g className="hedgehog-note-2" fill="var(--signal)">
        <path d="M172 44v-16l10-2.5v13.5a3.6 3.6 0 1 1-2.2-3.2v-7.5l-5.6 1.4V44a3.6 3.6 0 1 1-2.2-3.2z" />
      </g>

      {/* Main bouncing/swaying hedgehog body */}
      <g className="hedgehog-body-dance">
        {/* Back spiky quills crown */}
        <g className="hedgehog-quills">
          <path
            d="M52 104 L41 88 L56 84 L48 64 L68 68 L68 46 L86 58 L95 36 L110 52 L125 36 L134 58 L152 46 L152 68 L172 64 L164 84 L179 88 L168 104 L176 122 L158 128 L158 140 L62 140 L62 128 L44 122 Z"
            fill="#4A3528"
            stroke="#2D1E16"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Inner quill highlights */}
          <path
            d="M64 82 L58 68 L74 72 L78 55 L92 64 L103 48 L110 60 L117 48 L128 64 L142 55 L146 72 L162 68 L156 82"
            fill="none"
            stroke="#7A5B47"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Studio headphones band & signal-orange earcups */}
        <path
          d="M68 82 C68 50, 152 50, 152 82"
          fill="none"
          stroke="#252A34"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path
          d="M72 80 C72 54, 148 54, 148 80"
          fill="none"
          stroke="#596274"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect
          x="59"
          y="76"
          width="13"
          height="22"
          rx="5"
          fill="var(--signal)"
          stroke="#1A1D24"
          strokeWidth="2"
        />
        <rect
          x="148"
          y="76"
          width="13"
          height="22"
          rx="5"
          fill="var(--signal)"
          stroke="#1A1D24"
          strokeWidth="2"
        />

        {/* Little round ears peeking beside headphones */}
        <circle cx="77" cy="74" r="8" fill="#D9B89C" stroke="#4A3528" strokeWidth="2" />
        <circle cx="77" cy="74" r="4" fill="#F0B7A4" />
        <circle cx="143" cy="74" r="8" fill="#D9B89C" stroke="#4A3528" strokeWidth="2" />
        <circle cx="143" cy="74" r="4" fill="#F0B7A4" />

        {/* Rounded warm cream belly & face */}
        <ellipse
          cx="110"
          cy="108"
          rx="41"
          ry="37"
          fill="#E8CFB8"
          stroke="#4A3528"
          strokeWidth="2.2"
        />
        <ellipse cx="110" cy="120" rx="28" ry="22" fill="#F4E3D2" />

        {/* Expressive eyes with periodic blink */}
        <g className="hedgehog-eye">
          <circle cx="94" cy="95" r="4.8" fill="#181A20" />
          <circle cx="92.6" cy="93.3" r="1.6" fill="#FFFFFF" />
        </g>
        <g className="hedgehog-eye">
          <circle cx="126" cy="95" r="4.8" fill="#181A20" />
          <circle cx="124.6" cy="93.3" r="1.6" fill="#FFFFFF" />
        </g>

        {/* Warm rosy cheeks */}
        <ellipse cx="83" cy="103" rx="5.5" ry="3.2" fill="#E88B84" opacity="0.65" />
        <ellipse cx="137" cy="103" rx="5.5" ry="3.2" fill="#E88B84" opacity="0.65" />

        {/* Cute pointed snout & shiny nose + happy smile */}
        <path
          d="M103 102 Q110 97 117 102 Q114 111 110 112 Q106 111 103 102 Z"
          fill="#D6B192"
        />
        <ellipse cx="110" cy="103" rx="4.5" ry="3.4" fill="#231915" />
        <ellipse cx="108.8" cy="102" rx="1.4" ry="0.9" fill="#FFFFFF" opacity="0.8" />
        <path
          d="M104 112 Q110 118 116 112"
          fill="none"
          stroke="#4A3528"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Dancing front paws pumping alternately */}
        <g className="hedgehog-paw-l">
          <ellipse
            cx="69"
            cy="115"
            rx="10"
            ry="6.5"
            fill="#D8B394"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>
        <g className="hedgehog-paw-r">
          <ellipse
            cx="151"
            cy="115"
            rx="10"
            ry="6.5"
            fill="#D8B394"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>

        {/* Tapping dancing feet */}
        <g className="hedgehog-foot-l">
          <ellipse
            cx="91"
            cy="146"
            rx="11"
            ry="6.5"
            fill="#C99F7C"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>
        <g className="hedgehog-foot-r">
          <ellipse
            cx="129"
            cy="146"
            rx="11"
            ry="6.5"
            fill="#C99F7C"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>
      </g>
    </svg>
  </div>
);
