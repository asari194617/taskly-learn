type MascotProps = {
  mood?: "study" | "happy" | "think";
  className?: string;
};

export function Mascot({ mood = "study", className }: MascotProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 260 220"
      aria-hidden="true"
      focusable="false"
      fill="none"
      strokeWidth="4.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse cx="131" cy="194" rx="119" ry="12" fill="#0e677e" opacity=".11" />
      {/* Dorsal plates and curled tail */}
      <g fill="#ffda55" stroke="#df8d20">
        <path
          transform={mood === "think" ? "rotate(-10 120 99)" : undefined}
          d="M111 26 124 9Q130 2 136 10L148 32M148 32 169 21Q178 17 179 28L180 53M177 53 195 49Q207 47 203 59L195 81"
        />
        <path d="m182 107 17-3q11-1 8 9l-9 21 20-1q9 1 5 9l-9 16" />
      </g>
      <g stroke="#087779" fill="#39e1c2">
        <path d="M176 101c22 12 21 45 41 47 14 2 19-6 27-16 6-8 12-4 11 6-2 35-30 52-65 50l-49-1" />
        <path d="M174 174c39 7 68-5 79-34-3 35-35 49-63 46l-27-1" stroke="none" fill="#0dc4ae" />
        <path d="M80 113c-15 13-19 41-10 60 8 17 26 22 55 22s60-5 67-24c6-16 0-44-13-59" />
        <path
          d="M167 118c14 33 3 64-28 73 29 0 45-10 51-21 6-16-2-42-12-55"
          fill="#0dc4ae"
          stroke="none"
        />
        <ellipse cx="121" cy="164" rx="41" ry="35" stroke="none" fill="#fffdf1" />
        <path d="M190 193c12-7 15-21 8-32-6-10-17-10-25-2-9 9-12 23-10 31 2 8 16 9 27 3Z" />
        <path d="M181 169c2-4 5-6 9-5" stroke="#a1f8dd" />
        <path d="M87 119c-12 4-22 12-26 25-4 18 7 24 20 18l17-14" />
      </g>
      {/* Head */}
      <g transform={mood === "think" ? "rotate(-9 120 99)" : "rotate(4 120 99)"}>
        <path
          fill="#39e1c2"
          stroke="#087779"
          d="M58 76C62 36 91 17 127 17c43 0 72 30 72 71 0 37-31 52-78 52-48 0-78-13-78-39 0-12 5-20 15-25Z"
        />
        <path
          fill="#0dc4ae"
          d="M153 24c31 19 38 57 23 82-15 24-59 30-108 20 15 8 36 12 60 12 44-1 69-18 69-50 0-27-15-55-44-64Z"
        />
        <path d="M78 52c6-9 14-15 25-19" stroke="#9bf7de" strokeWidth="7" />
        <circle cx="115" cy="30" r="3.5" fill="#9bf7de" />
        <g fill="#099f98">
          <ellipse cx="175" cy="64" rx="4" ry="6" transform="rotate(-23 175 64)" />
          <circle cx="166" cy="54" r="3.5" />
          <circle cx="164" cy="66" r="2.8" />
        </g>
        <g fill="#ff9eac">
          <ellipse cx="62" cy="94" rx="11" ry="7" />
          <ellipse cx="158" cy="94" rx="13" ry="7.5" />
        </g>
        <path d="M94 91v1m14-1v1" stroke="#087779" strokeWidth="5.5" />
        {mood === "happy" ? (
          <path d="M69 81q6-17 17-3m45 0q9-15 18 2" stroke="#133859" strokeWidth="6.5" />
        ) : (
          <g fill="#133859" transform={mood === "think" ? "translate(-2 -5)" : undefined}>
            <ellipse cx="77" cy="78" rx="8" ry="11" />
            <ellipse cx="139" cy="78" rx="8.5" ry="11.5" />
            <g fill="white">
              <circle cx="74.5" cy="74" r="3.1" />
              <circle cx="136.5" cy="74" r="3.4" />
            </g>
          </g>
        )}
        {mood === "think" ? (
          <ellipse cx="103" cy="111" rx="6" ry="7" fill="#133859" />
        ) : (
          <g transform={mood === "happy" ? "translate(-24 -36) scale(1.24 1.34)" : undefined}>
            <path d="M85 105q17 6 39-1c-3 24-34 26-39 1Z" fill="#133859" stroke="#133859" />
            <path d="M94 116q9-8 22-2-11 13-22 2Z" fill="#ff8891" />
            <path d="m111 107 9-1-2 6q-1 2-3 0Z" fill="white" />
          </g>
        )}
      </g>
      {/* Open notebook */}
      <g stroke="#2c5183">
        <path d="M31 161 11 193q-4 7 5 8l64 6q10 10 22 2l67-4q9-1 6-8l-15-33Z" fill="#529afb" />
        <path d="M36 155q32-5 58 9 26-11 61-4l14 36q-42-5-77 6-35-13-72-10Z" fill="#fff" />
        <path d="m94 165-2 35" stroke="#afc8e1" strokeWidth="3.5" />
        <path
          d="M41 166q18-2 36 4m-41 6q8-1 15 0m61 2q15-4 29-3m-27 12q14-4 34-3"
          stroke="#bcd4ee"
          strokeWidth="3.5"
        />
      </g>
      {/* Pencil and paws */}
      <g stroke="#234580" transform="translate(65 182) rotate(-29)">
        <path d="M-11-22v-74q0-7 7-7h8q7 0 7 7v74L0 0Z" fill="#4789ff" />
        <path d="M-6-78v51" stroke="#8ed9ff" />
        <path d="M-11-88v-8q0-7 7-7h8q7 0 7 7v8Z" fill="#ff929c" />
        <path d="M-11-88h22v9h-22Z" fill="#d2edff" strokeWidth="3.5" />
        <path d="M-11-22q5-6 11 0 5-6 11 0L0 0Z" fill="#ffdbac" strokeWidth="3.5" />
        <path d="M-4-9Q0-11 4-9L0 0Z" fill="#234580" stroke="none" />
      </g>
      <g fill="#39e1c2" stroke="#087779">
        <path d="M65 134c-7-8-21-7-27 1-7 10 1 23 11 24 9 1 17-4 19-11" />
        <path d="M170 132c-3 20-9 35-31 40-14 3-24-4-22-14 2-9 10-14 22-16" />
        <path d="M122 164q21 8 40-11-3 10-22 16-12 3-18-5Z" fill="#0dc4ae" stroke="none" />
      </g>
      {mood === "think" ? (
        <path d="M223 41a11 11 0 1 1 16 9q-7 3-7 10m-1 12v1" stroke="#3b7ada" strokeWidth="7" />
      ) : (
        <g fill="#ffce30" stroke="#ffce30" strokeWidth="3">
          <path d="M28 34q1 13 12 14-11 1-12 14-2-13-12-14 10-1 12-14Zm201 35q1 15 14 16-13 2-14 16-2-14-14-16 12-1 14-16Z" />
          {mood === "happy" && <path d="M54 14v12m-6-6h12m171 8v13m-6-6h12" strokeWidth="6" />}
        </g>
      )}
    </svg>
  );
}
