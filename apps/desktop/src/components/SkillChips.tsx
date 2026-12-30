export const EXECUTIVE_SKILLS = [
  { label: "Meeting prep", prompt: "Help me prepare for an upcoming meeting: create an agenda, a pre-read summary, and 5 sharp questions I should ask." },
  { label: "Weekly report", prompt: "Draft my weekly executive report: progress, risks, decisions needed, and next week's priorities. Save it as a markdown file in the workspace." },
  { label: "Email draft", prompt: "Draft a concise, professional email for me. Ask me for the recipient, topic, and tone if I have not given them." },
  { label: "Market research", prompt: "Research a market or competitor for me: search the web, summarize the key findings, and save a briefing document in the workspace." },
];

export function SkillChips({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="skill-chips">
      {EXECUTIVE_SKILLS.map((skill) => (
        <button key={skill.label} className="btn chip" onClick={() => onPick(skill.prompt)}>
          {skill.label}
        </button>
      ))}
    </div>
  );
}
