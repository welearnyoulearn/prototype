// Career guidance content for Class 8 to 10 (#661): interest areas, the questions that point to them, streams after
// Class 10 and career cards. AP and Telangana first. Every stream and card names its source and the day it was last
// checked against that source, so a wrong exam or rule can be traced and fixed. Change a fact only after reading
// the source again, and move CHECKED_ON with it.

export const CHECKED_ON = '2026-12-27'

export type InterestArea = 'build' | 'explore' | 'create' | 'help' | 'lead' | 'organise'
export const INTEREST_AREAS: readonly InterestArea[] = ['build', 'explore', 'create', 'help', 'lead', 'organise']
export const INTEREST_LABEL: Record<InterestArea, string> = {
  build: 'Making and fixing things',
  explore: 'Finding out how things work',
  create: 'Creating and designing',
  help: 'Helping and teaching people',
  lead: 'Leading and persuading',
  organise: 'Organising and working with numbers',
}

export type Question = { id: string; area: InterestArea; text: string }
// Two plain questions per area. Answers: 2 = I like this, 1 = Not sure, 0 = Not for me.
export const QUESTIONS: readonly Question[] = [
  { id: 'q1', area: 'build', text: 'Fixing a cycle, a fan or a phone charger' },
  { id: 'q2', area: 'explore', text: 'Doing an experiment to see what happens' },
  { id: 'q3', area: 'create', text: 'Drawing, painting or making a poster' },
  { id: 'q4', area: 'help', text: 'Explaining a lesson to a friend who is stuck' },
  { id: 'q5', area: 'lead', text: 'Leading a team for a school event' },
  { id: 'q6', area: 'organise', text: 'Keeping accounts, lists or records neat and correct' },
  { id: 'q7', area: 'build', text: 'Building a model or using tools' },
  { id: 'q8', area: 'explore', text: 'Solving puzzles and tricky maths problems' },
  { id: 'q9', area: 'create', text: 'Writing stories, making videos or music' },
  { id: 'q10', area: 'help', text: 'Looking after someone who is unwell or sad' },
  { id: 'q11', area: 'lead', text: 'Speaking in front of the class or debating' },
  { id: 'q12', area: 'organise', text: 'Planning a budget for a trip or a party' },
]

export type SubjectGroup = 'maths' | 'physics' | 'biology' | 'social' | 'english' | 'language'
export const SUBJECT_LABEL: Record<SubjectGroup, string> = {
  maths: 'Maths', physics: 'Physical Science', biology: 'Biology', social: 'Social Studies', english: 'English', language: 'First language',
}

export type Source = { name: string; url: string }
const BIEAP: Source = { name: 'Board of Intermediate Education, Andhra Pradesh', url: 'https://bieap.apcfss.in' }
const AP_POLYCET: Source = { name: 'AP POLYCET', url: 'https://polycetap.ap.gov.in' }
const TG_POLYCET: Source = { name: 'TG POLYCET, SBTET Telangana', url: 'https://polycet.sbtet.telangana.gov.in' }
const DGT_CTS: Source = { name: 'Craftsmen Training Scheme, DGT', url: 'https://dgt.gov.in/en/CTS' }

export type StreamKey = 'mpc' | 'bipc' | 'mec' | 'cec' | 'hec' | 'diploma' | 'iti'
export type Stream = {
  key: StreamKey; name: string; what: string; years: string
  subjects: SubjectGroup[]; interests: InterestArea[]; source: Source
}
export const STREAMS: readonly Stream[] = [
  { key: 'mpc', name: 'MPC (Maths, Physics, Chemistry)', years: '2 years of Intermediate',
    what: 'Leads to engineering, technology, B.Sc, architecture and the Air Force and Navy wings of NDA.',
    subjects: ['maths', 'physics'], interests: ['build', 'explore'], source: BIEAP },
  { key: 'bipc', name: 'BiPC (Biology, Physics, Chemistry)', years: '2 years of Intermediate',
    what: 'Leads to medicine, pharmacy, agriculture and B.Sc in life sciences.',
    subjects: ['biology', 'physics'], interests: ['explore', 'help'], source: BIEAP },
  { key: 'mec', name: 'MEC (Maths, Economics, Commerce)', years: '2 years of Intermediate',
    what: 'Leads to B.Com, chartered accountancy, economics and business studies.',
    subjects: ['maths', 'social'], interests: ['organise', 'lead'], source: BIEAP },
  { key: 'cec', name: 'CEC (Civics, Economics, Commerce)', years: '2 years of Intermediate',
    what: 'Leads to B.Com, chartered accountancy, business studies and law.',
    subjects: ['social'], interests: ['organise', 'lead'], source: BIEAP },
  { key: 'hec', name: 'HEC (History, Economics, Civics)', years: '2 years of Intermediate',
    what: 'Leads to BA, law, journalism, teaching and civil services.',
    subjects: ['social', 'language'], interests: ['help', 'lead', 'create'], source: BIEAP },
  { key: 'diploma', name: 'Polytechnic diploma', years: '3 years',
    what: 'A diploma in engineering or technology right after Class 10, through POLYCET in AP and Telangana. Leads to a technician job or further study.',
    subjects: ['maths', 'physics'], interests: ['build', 'explore'], source: AP_POLYCET },
  { key: 'iti', name: 'ITI trade', years: '1 or 2 years',
    what: 'Hands-on training in a trade such as electrician, fitter or welder at an Industrial Training Institute, then an apprenticeship or a job.',
    subjects: [], interests: ['build'], source: DGT_CTS },
]
export const STREAM_NOTE = 'Andhra Pradesh’s intermediate board has proposed more subject combinations; check the groups a college offers before you join.'
export const POLYCET_SOURCES: readonly Source[] = [AP_POLYCET, TG_POLYCET]

export type Exam = { name: string; by: string; when: string; source: Source }
const JEE_MAIN: Exam = { name: 'JEE Main', by: 'National Testing Agency', when: 'In or after Class 12', source: { name: 'JEE Main, NTA', url: 'https://jeemain.nta.nic.in' } }
const AP_EAPCET: Exam = { name: 'AP EAPCET', by: 'JNTU Kakinada for APSCHE', when: 'In or after Intermediate', source: { name: 'AP EAPCET', url: 'https://cets.apsche.ap.gov.in/EAPCET/EapcetHomePages/AboutUS' } }
const TG_EAPCET: Exam = { name: 'TG EAPCET', by: 'JNTU Hyderabad for TGCHE', when: 'In or after Intermediate', source: { name: 'TG EAPCET', url: 'https://eapcet.tgche.ac.in' } }
const NEET_UG: Exam = { name: 'NEET-UG', by: 'National Testing Agency', when: 'In or after Class 12', source: { name: 'NEET-UG, NTA', url: 'https://neet.nta.nic.in' } }
const POLYCET: Exam = { name: 'POLYCET (AP or Telangana)', by: 'The state technical education board', when: 'In Class 10', source: AP_POLYCET }
const CA_FOUNDATION: Exam = { name: 'CA Foundation', by: 'ICAI', when: 'Register after Class 10; write it after Class 12', source: { name: 'ICAI Board of Studies', url: 'https://icai.org/post/provisional-registration-foundation-course-after-passing-class-x' } }
const CLAT: Exam = { name: 'CLAT', by: 'Consortium of National Law Universities', when: 'In or after Class 12', source: { name: 'Consortium of NLUs', url: 'https://consortiumofnlus.ac.in' } }
const NDA: Exam = { name: 'NDA and NA exam', by: 'UPSC', when: 'In or after Class 12', source: { name: 'UPSC', url: 'https://upsc.gov.in' } }
const CSE: Exam = { name: 'Civil Services Examination', by: 'UPSC', when: 'After a degree', source: { name: 'UPSC', url: 'https://upsc.gov.in' } }
const NIFT: Exam = { name: 'NIFT entrance', by: 'NIFT', when: 'In or after Class 12', source: { name: 'NIFT', url: 'https://nift.ac.in' } }

export type CareerKey =
  | 'engineer' | 'software' | 'doctor' | 'pharmacist' | 'agriculture' | 'ca'
  | 'lawyer' | 'defence' | 'civil_services' | 'designer' | 'technician' | 'electrician'
export type Career = {
  key: CareerKey; title: string; what: string; streams: StreamKey[]; interests: InterestArea[]
  path: string; exams: Exam[]; source: Source
}
export const CAREERS: readonly Career[] = [
  { key: 'engineer', title: 'Engineer', what: 'Designs and builds machines, roads, buildings, power and electronics.',
    streams: ['mpc', 'diploma'], interests: ['build', 'explore'],
    path: 'MPC, then a 4-year B.Tech. A polytechnic diploma is another way in.',
    exams: [JEE_MAIN, AP_EAPCET, TG_EAPCET], source: AP_EAPCET.source },
  { key: 'software', title: 'Software developer', what: 'Writes the programs and apps that run on phones and computers.',
    streams: ['mpc', 'diploma'], interests: ['explore', 'organise', 'create'],
    path: 'MPC, then B.Tech in computer science, or a B.Sc or BCA.',
    exams: [JEE_MAIN, AP_EAPCET, TG_EAPCET], source: JEE_MAIN.source },
  { key: 'doctor', title: 'Doctor', what: 'Finds out why people are ill and treats them.',
    streams: ['bipc'], interests: ['help', 'explore'],
    path: 'BiPC, then MBBS (about five and a half years with the internship).',
    exams: [NEET_UG], source: NEET_UG.source },
  { key: 'pharmacist', title: 'Pharmacist', what: 'Prepares and checks medicines and explains how to take them safely.',
    streams: ['bipc', 'mpc'], interests: ['explore', 'help', 'organise'],
    path: 'BiPC or MPC, then a B.Pharm.',
    exams: [AP_EAPCET, TG_EAPCET], source: AP_EAPCET.source },
  { key: 'agriculture', title: 'Agriculture graduate', what: 'Helps farmers grow better crops and look after soil, water and animals.',
    streams: ['bipc'], interests: ['build', 'explore'],
    path: 'BiPC, then a B.Sc in agriculture.',
    exams: [AP_EAPCET, TG_EAPCET], source: AP_EAPCET.source },
  { key: 'ca', title: 'Chartered accountant', what: 'Keeps a business’s accounts correct, checks them and advises on tax.',
    streams: ['mec', 'cec'], interests: ['organise', 'lead'],
    path: 'Any stream works; MEC or CEC helps. Foundation, then Intermediate and Final, with practical training.',
    exams: [CA_FOUNDATION], source: CA_FOUNDATION.source },
  { key: 'lawyer', title: 'Lawyer', what: 'Advises people and companies on the law and speaks for them in court.',
    streams: ['hec', 'cec', 'mec'], interests: ['lead', 'help'],
    path: 'Any stream, then a 5-year law degree after Class 12, or a 3-year LLB after a degree.',
    exams: [CLAT], source: CLAT.source },
  { key: 'defence', title: 'Officer in the Army, Navy or Air Force', what: 'Leads soldiers, sailors or air warriors and protects the country.',
    streams: ['mpc', 'hec', 'cec', 'bipc', 'mec'], interests: ['lead', 'build'],
    path: 'Any stream for the Army wing of NDA; the Air Force and Navy wings need Physics, Chemistry and Maths in Class 12.',
    exams: [NDA], source: { name: 'UPSC NDA and NA Examination (I) 2027 notice', url: 'https://www.upsc.gov.in/uploads/2026/09/Notif-NDANA-I-27-Engl-02122027.pdf' } },
  { key: 'civil_services', title: 'Civil servant (IAS, IPS and others)', what: 'Runs districts, police and government departments.',
    streams: ['hec', 'cec', 'mec', 'mpc', 'bipc'], interests: ['lead', 'help', 'organise'],
    path: 'Any stream, then any degree, then the UPSC Civil Services Examination.',
    exams: [CSE], source: CSE.source },
  { key: 'designer', title: 'Designer', what: 'Designs clothes, products, homes, books or screens that look good and work well.',
    streams: ['hec', 'mpc', 'cec', 'mec', 'bipc'], interests: ['create'],
    path: 'Any stream, then a 4-year design degree.',
    exams: [NIFT], source: NIFT.source },
  { key: 'technician', title: 'Diploma engineer or technician', what: 'Installs, runs and repairs machines and equipment in factories, labs and workshops.',
    streams: ['diploma'], interests: ['build', 'explore'],
    path: 'A 3-year polytechnic diploma straight after Class 10.',
    exams: [POLYCET], source: AP_POLYCET },
  { key: 'electrician', title: 'Electrician', what: 'Wires and repairs electrical systems in homes, shops and factories.',
    streams: ['iti'], interests: ['build'],
    path: 'An ITI electrician trade after Class 10, then an apprenticeship.',
    exams: [], source: DGT_CTS },
]

export const NMMS = {
  name: 'National Means-cum-Merit Scholarship (NMMS)',
  what: 'Rs 12,000 a year from Class 9 to Class 12 for students of government, aided and local body schools whose family income is up to Rs 3.5 lakh a year. The selection test is in Class 8, and Class 7 marks of at least 55% are needed to sit it (50% for SC and ST students).',
  source: { name: 'Department of School Education, NMMSS', url: 'https://dsel.education.gov.in/scheme/nmmss' } as Source,
}

export const TALK_TOGETHER: readonly string[] = [
  'Which subjects do you look forward to, and which ones feel hard?',
  'What do you do in your free time without anyone asking you to?',
  'Which jobs have you seen up close, in the family or near home? What did you like about them?',
  'Is there a job you are curious about but don’t know much about yet? Let’s read its card together.',
  'What matters most to you in a job: helping people, making things, money, staying near home, or something else?',
  'What would you like to try this year to find out more: a project, a visit, or talking to someone who does that job?',
]
