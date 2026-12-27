// Sub-categories inside a field, so no list in the role menu is longer than about ten. Rules are tried in order on the role's name; the first that matches wins.

/** field (a role's group) -> [[label, pattern on the lower case name]]. A field with no rule for a name uses the last label, which has no pattern. */
const RULES = {
  "Software": [
    ["Cloud and security", /secur|penetration|governance, risk|devops|platform|cloud|architect/],
    ["Web and apps", /web|front end|full stack|mobile|rails|php|blockchain/],
    ["IT, support and testing", /qa and|test and eval|embedded test|configuration|network|systems admin|it support|it analyst|application support|database admin|data center/],
    ["Business platforms and customer-facing", /salesforce|servicenow|sharepoint|rpa|integration|sap or erp|developer relations|technical writer|solutions or sales|account manager|consultant/],
    ["Back end and languages", /back end|software engineer|python|c\+\+|go or rust|java/],
    ["Systems, games and research"],
  ],
  "Hardware": [
    ["Embedded and firmware", /embedded|firmware/],
    ["Chip design", /fpga|silicon|digital design|verification|physical design|semiconductor/],
    ["Robotics and controls", /mechatronics|controls|automation engineer|guidance/],
    ["Power and batteries", /power|battery/],
    ["Technicians and field work", /technician|field service|cables|emi,|data center|telecom|hardware or test/],
    ["Electrical and electronics design"],
  ],
  "Engineering": [
    ["Aerospace and systems", /aero|propulsion|guidance|avionics|systems engineer|stress/],
    ["Manufacturing and quality", /manufactur|cnc|industrial|quality|reliab|process or|packaging/],
    ["Energy, vehicles and health", /nuclear|petroleum|renewable|naval|automotive|safety|biomedical/],
    ["Projects and civil", /project engineer|transportation|outside plant|architectural|geolog/],
    ["Mechanical and product design"],
  ],
  "Data and AI": [
    ["AI and machine learning", /\bai\b|machine learning|computer vision|nlp/],
    ["Data engineering", /data engineer|analytics engineer|database/],
    ["Quant, risk and trading", /quant|trader|actuar|credit|risk/],
    ["Data science and analysis"],
  ],
  "Business": [
    ["Marketing and communications", /marketing|social media|content writer|communications|brand|events|sports|market or user/],
    ["People, product and projects", /recruit|human resources|training|product manager|program manager|project manager|scrum|configuration/],
    ["Sales and customer", /sales|account executive|account manager|business development|customer success|implementation/],
    ["Supply chain and operations", /supply|logistics|procurement|operations|planner|contracts/],
    ["Banking, investing and insurance", /bank|investment|mergers|underwriter|insurance|advisor|compliance/],
    ["Accounting and finance", /financial analyst|accountant|audit|tax|payroll|payable|pricing/],
    ["Strategy, consulting and research"],
  ],
  "Design and media": [
    ["Media, sound and arts", /video|animator|sound|audio|journal|merch|museum|photograph/],
    ["Visual and product design"],
  ],
  "Science and health": [
    ["Lab and biotech", /biolog|\blab |lab$|pharmacovigilance|pharma and biotech|regulatory|clinical|biomanufacturing/],
    ["Nursing and patient care", /nurse|aide|medical assistant|emt|scribe|dental|veterinary/],
    ["Therapy and allied health", /therapy|athletic|imaging|counselor|social worker|respiratory|dosimetry|dietitian|pharmacist|pharmacy tech/],
    ["Health administration and public health", /public health|healthcare admin|health information|patient access/],
    ["Research and environment"],
  ],
  "Office and service": [
    ["Retail, food and travel", /retail|store or restaurant|cook|server|hotel|travel/],
    ["Office and admin"],
  ],
  "Civil and construction": [
    ["Construction and surveying", /construction|estimator|surveyor/],
    ["Architecture, planning and real estate", /architect|interior|urban|real estate/],
    ["Civil and structural engineering"],
  ],
  "Education, law and government": [
    ["Law", /legal|paralegal|attorney|patent/],
    ["Government and public safety", /policy|intelligence|law enforcement|emergency|translator/],
    ["Teaching and schools"],
  ],
  "Trades and technicians": [
    ["Production, transport and services", /operator|warehouse|driver|pilot|security officer|landscaping|custodian|cosmetology/],
    ["Building and repair"],
  ],
};

/** A field's sub-categories in the order the menu lists them. */
export const subgroups = (group) => RULES[group]?.map(([label]) => label) ?? ["Other"];

/** The sub-category of a role within its field, from its name. A field with no rules, such as a pasted posting, is one list: "Other". */
export function subgroup(role) {
  const rules = RULES[role.group];
  if (!rules) return "Other";
  const name = role.name.toLowerCase();
  return (rules.find(([, pattern]) => pattern?.test(name)) ?? rules.at(-1))[0];
}
