export type Lang = 'en' | 'te'

const en = {
  // Auth
  parentPortal: 'Parent Portal',
  tagline: "Track your child's schedule, fees, exams, and more",
  searchSchool: 'Search your school',
  typeSchool: 'Type school name...',
  verifyChild: 'Verify your child',
  verifySubtitle: "Enter your child's roll number and your registered phone number",
  rollNumber: "Child's Roll Number",
  rollPlaceholder: 'e.g. 2024-08A-001',
  phoneNumber: 'Your Phone Number',
  phonePlaceholder: 'Registered parent phone',
  verifying: 'Verifying...',
  accessDashboard: 'Access Dashboard',
  back: '← Back',
  searching: 'Searching...',

  // Header
  home: '← Home',
  grade: 'Grade',
  section: 'Section',
  roll: 'Roll',
  resultsToSign: (n: number) => `${n} result${n > 1 ? 's' : ''} to sign`,
  feeOverdue: (n: number) => `${n} fee overdue`,
  switchChild: 'Switch child',

  // Nav
  nav: {
    overview:     'Overview',
    'daily-quiz': 'Daily Report',
    'weekly-test': 'Weekly Test',
    'teacher-chat': 'Teacher Chats',
    announcements: 'Announcements',
    syllabus:     'Syllabus',
    library:      'Digital Library',
    rewards:      'Rewards',
    attendance:   'Attendance',
    today:        "Today's Schedule",
    calendar:     'School Calendar',
    fees:         'Fees',
    exams:        'Exam Calendar',
    results:      'Results',
    'weekly-tests': 'Weekly Tests',
    activity:     'Activity Log',
    'ai-chats':   'AI Chat History',
    search:       'Search',
    'screen-time': 'Screen Time',
    'mood-checkin': 'Wellbeing',
    careers: 'Careers',
    bus: 'Bus',
    'stress-helper': 'Stress Helper',
    'expert-sessions': 'Psychologist',
    tuitions:     'Tuitions',
    profile:      'Profile',
    help:         'WLYL Help',
  },

  // Language
  language: 'Language',

  // Overview
  yourChild: 'Your Child',
  // "All features" window
  allFeatures: 'All features',
  findFeature: 'Find a feature…',
  closeAllFeatures: 'Close all features',
  whatsNew: "What's new",
  unreadCount: (n: number) => `${n} unread`,
  moreCount: (n: number) => `+${n} more`,
  noFeatureMatch: (q: string) => `No features match “${q}”.`,
  navGroups: { home: 'Home', learning: 'Learning', school: 'School', account: 'Account' },
  thisMonth: 'This month',
  upcomingExams: 'Upcoming Exams',
  pendingSignoff: 'Pending Sign-off',
  outstandingFees: 'Outstanding Fees',
  thisWeeksTest: "This Week's Test",
  excellent: '🌟 Excellent!',
  goodEffort: '👍 Good effort',
  needsRevision: '📖 Needs revision',
  latestResult: 'Latest Result',
  viewFullCalendar: 'View full calendar →',
  signOffNeeded: 'sign-off needed',
  signNow: 'Sign now',
  done: 'Done',
  schoolNotices: 'School Notices',
  urgent: 'Urgent',
  today: 'Today',
  tomorrow: 'Tomorrow',
  daysAway: (n: number) => `${n} days`,
  notices: (n: number) => `${n} notice${n > 1 ? 's' : ''}`,
  moreNotices: (n: number) => `+${n} more notice${n > 1 ? 's' : ''}`,
  expires: 'Expires:',

  // Today's schedule
  refresh: 'Refresh',
  noTimetableToday: 'No timetable for today',
  noTimetableHint: 'It may be a holiday or timetable is not set up yet',
  timetableFailed: 'This couldn’t be loaded. Press Refresh to try again.',
  freePeriod: 'Free Period',
  now: 'NOW',

  // Syllabus
  syllabusProgress: 'Syllabus Progress',
  syllabusSubtitle: 'Track what topics your child has covered in each subject',

  // Attendance
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  attendancePct: 'Attendance %',
  monthlyBreakdown: 'Monthly Breakdown',
  recentDays: 'Recent Days',
  noData: 'No data',
  noAttendance: 'No attendance data available',

  // Fees
  feeDetails: 'Fee Details',
  totalDue: 'Total Due',
  paid: 'Paid',
  outstanding: 'Outstanding',
  payOnline: 'Pay Online',
  balance: 'Balance:',
  paymentVerifyHint: 'Payment will be verified by school admin',
  amount: 'Amount (₹)',
  upiRef: 'UPI ID / Ref (optional)',
  submitPayment: (amt: string) => `Submit Payment of ${amt}`,
  submitting: 'Submitting…',
  cancel: 'Cancel',
  feeLedger: 'Fee Ledger',
  paymentHistory: 'Payment History',
  paymentSuccess: 'Payment submitted successfully!',
  receipt: 'Receipt:',
  adminVerify: 'Admin will verify shortly',
  pendingVerify: 'Pending verify',
  confirmed: 'Confirmed',
  noFeeEntries: (yr: string) => `No fee entries for ${yr}`,
  pay: 'Pay',
  dueDate: 'Due',

  // Exams
  examCalendar: 'Exam Calendar',
  subjects: 'Subjects:',
  noUpcomingExams: 'No upcoming exams scheduled',

  // Results
  parentSignoff: 'Parent Sign-off',
  acknowledged: 'Acknowledged',
  yourName: 'Your name',
  confirm: 'Confirm',
  noResults: 'No published results yet',
  passing: 'Pass',

  // Weekly tests
  weeklyTests: 'Weekly Tests',
  noTestHistory: 'No test history yet',
  score: 'Score',
  submitted: 'Submitted',
  missed: 'Missed',

  // Activity
  activityLog: 'Activity Log',
  lastDays: (n: number) => `Last ${n} days`,
  noActivity: 'No activity recorded',
  sessions: 'Sessions',
  minutes: 'Minutes',

  // AI Chats
  aiChatHistory: 'AI Chat History',
  noChats: 'No chat sessions yet',

  // Result sign-off modal
  signoffTitle: 'Sign-off Required',
  signoffHint: 'Enter your name to acknowledge these results',
  saving: 'Saving...',
}

const te: typeof en = {
  // Auth
  parentPortal: 'తల్లిదండ్రుల పోర్టల్',
  tagline: 'మీ పిల్లల వేళాపట్టిక, రుసుములు, పరీక్షలు మరియు మరిన్నింటిని ట్రాక్ చేయండి',
  searchSchool: 'మీ పాఠశాల వెతకండి',
  typeSchool: 'పాఠశాల పేరు టైప్ చేయండి...',
  verifyChild: 'మీ పిల్లవాడిని ధృవీకరించండి',
  verifySubtitle: 'మీ పిల్లవాని హాజరు సంఖ్య మరియు మీ నమోదిత ఫోన్ నంబర్ నమోదు చేయండి',
  rollNumber: 'పిల్లవాని హాజరు సంఖ్య',
  rollPlaceholder: 'ఉదా: 2024-08A-001',
  phoneNumber: 'మీ ఫోన్ నంబర్',
  phonePlaceholder: 'నమోదిత తల్లిదండ్రుల ఫోన్',
  verifying: 'ధృవీకరిస్తున్నారు...',
  accessDashboard: 'డాష్‌బోర్డ్ తెరవండి',
  back: '← వెనక్కు',
  searching: 'వెతుకుతున్నారు...',

  // Header
  home: '← హోమ్',
  grade: 'తరగతి',
  section: 'విభాగం',
  roll: 'హాజరు సంఖ్య',
  resultsToSign: (n: number) => `${n} ఫలితాలకు సంతకం అవసరం`,
  feeOverdue: (n: number) => `${n} రుసుము ఆలస్యం`,
  switchChild: 'వేరే పిల్లవాడు',

  // Nav
  nav: {
    overview:     'అవలోకనం',
    'daily-quiz': 'రోజువారీ నివేదిక',
    'weekly-test': 'వారపు పరీక్ష',
    'teacher-chat': 'టీచర్ చాట్‌లు',
    announcements: 'ప్రకటనలు',
    syllabus:     'పాఠ్యక్రమం',
    library:      'డిజిటల్ లైబ్రరీ',
    rewards:      'బహుమతులు',
    attendance:   'హాజరు',
    today:        'నేటి వేళాపట్టిక',
    calendar:     'పాఠశాల క్యాలెండర్',
    fees:         'రుసుములు',
    exams:        'పరీక్షల పంచాంగం',
    results:      'ఫలితాలు',
    'weekly-tests': 'వారపు పరీక్షలు',
    activity:     'కార్యకలాప నమోదు',
    'ai-chats':   'AI చాట్ చరిత్ర',
    search:       'శోధన',
    'screen-time': 'స్క్రీన్ సమయం',
    'mood-checkin': 'శ్రేయస్సు',
    careers: 'కెరీర్ మార్గదర్శనం',
    bus: 'బస్సు',
    'stress-helper': 'ఒత్తిడి సహాయం',
    'expert-sessions': 'మనస్తత్వ నిపుణులు',
    tuitions:     'ట్యూషన్లు',
    profile:      'ప్రొఫైల్',
    help:         'WLYL సహాయం',
  },

  // Language
  language: 'భాష',

  // Overview
  yourChild: 'మీ పిల్లవాడు',
  allFeatures: 'అన్ని ఫీచర్లు',
  findFeature: 'ఫీచర్ కోసం వెతకండి…',
  closeAllFeatures: 'అన్ని ఫీచర్లను మూసివేయండి',
  whatsNew: 'కొత్తవి',
  unreadCount: (n: number) => `${n} చదవనివి`,
  moreCount: (n: number) => `+${n} మరిన్ని`,
  noFeatureMatch: (q: string) => `“${q}” కి సరిపోయే ఫీచర్లు లేవు.`,
  navGroups: { home: 'హోమ్', learning: 'అభ్యాసం', school: 'పాఠశాల', account: 'ఖాతా' },
  thisMonth: 'ఈ నెల',
  upcomingExams: 'రాబోయే పరీక్షలు',
  pendingSignoff: 'సంతకం పెండింగ్',
  outstandingFees: 'బాకీ రుసుములు',
  thisWeeksTest: 'ఈ వారం పరీక్ష',
  excellent: '🌟 అద్భుతం!',
  goodEffort: '👍 మంచి ప్రయత్నం',
  needsRevision: '📖 పునర్విమర్శ అవసరం',
  latestResult: 'తాజా ఫలితం',
  viewFullCalendar: 'పూర్తి పంచాంగం చూడండి →',
  signOffNeeded: 'సంతకం అవసరం',
  signNow: 'ఇప్పుడే సంతకం',
  done: 'పూర్తయింది',
  schoolNotices: 'పాఠశాల నోటీసులు',
  urgent: 'అత్యవసర',
  today: 'నేడు',
  tomorrow: 'రేపు',
  daysAway: (n: number) => `${n} రోజులు`,
  notices: (n: number) => `${n} నోటీసు${n > 1 ? 'లు' : ''}`,
  moreNotices: (n: number) => `+${n} మరిన్ని నోటీసులు`,
  expires: 'గడువు తేదీ:',

  // Today's schedule
  refresh: 'తాజాచేయి',
  noTimetableToday: 'నేటికి వేళాపట్టిక లేదు',
  noTimetableHint: 'సెలవు రోజు కావచ్చు లేదా వేళాపట్టిక ఏర్పాటు కాలేదు',
  timetableFailed: 'దీన్ని లోడ్ చేయలేకపోయాం. మళ్ళీ ప్రయత్నించడానికి తాజాచేయి నొక్కండి.',
  freePeriod: 'విరామ వ్యవధి',
  now: 'ఇప్పుడు',

  // Syllabus
  syllabusProgress: 'పాఠ్యక్రమ పురోగతి',
  syllabusSubtitle: 'మీ పిల్లలు ప్రతి విషయంలో ఏ అంశాలు చదివారో తెలుసుకోండి',

  // Attendance
  present: 'హాజరు',
  absent: 'గైర్హాజరు',
  late: 'ఆలస్యం',
  attendancePct: 'హాజరు శాతం',
  monthlyBreakdown: 'నెలవారీ వివరాలు',
  recentDays: 'ఇటీవలి రోజులు',
  noData: 'డేటా లేదు',
  noAttendance: 'హాజరు డేటా అందుబాటులో లేదు',

  // Fees
  feeDetails: 'రుసుముల వివరాలు',
  totalDue: 'చెల్లించాల్సిన మొత్తం',
  paid: 'చెల్లించారు',
  outstanding: 'బాకీ',
  payOnline: 'ఆన్‌లైన్‌లో చెల్లించు',
  balance: 'మిగిలిన మొత్తం:',
  paymentVerifyHint: 'చెల్లింపు పాఠశాల నిర్వాహకుడు ధృవీకరిస్తారు',
  amount: 'మొత్తం (₹)',
  upiRef: 'UPI ID / రెఫరెన్స్ (ఐచ్ఛికం)',
  submitPayment: (amt: string) => `${amt} చెల్లించు`,
  submitting: 'సమర్పిస్తున్నారు…',
  cancel: 'రద్దు',
  feeLedger: 'రుసుముల పుస్తకం',
  paymentHistory: 'చెల్లింపు చరిత్ర',
  paymentSuccess: 'చెల్లింపు విజయవంతంగా సమర్పించబడింది!',
  receipt: 'రసీదు:',
  adminVerify: 'నిర్వాహకుడు త్వరలో ధృవీకరిస్తారు',
  pendingVerify: 'ధృవీకరణ పెండింగ్',
  confirmed: 'నిర్ధారించబడింది',
  noFeeEntries: (yr: string) => `${yr} కి రుసుము వివరాలు లేవు`,
  pay: 'చెల్లించు',
  dueDate: 'గడువు',

  // Exams
  examCalendar: 'పరీక్షల పంచాంగం',
  subjects: 'విషయాలు:',
  noUpcomingExams: 'రాబోయే పరీక్షలు ఏమీ లేవు',

  // Results
  parentSignoff: 'తల్లిదండ్రుల సంతకం',
  acknowledged: 'నిర్ధారించబడింది',
  yourName: 'మీ పేరు',
  confirm: 'నిర్ధారించు',
  noResults: 'ఇంకా ఫలితాలు ప్రచురించబడలేదు',
  passing: 'పాస్',

  // Weekly tests
  weeklyTests: 'వారపు పరీక్షలు',
  noTestHistory: 'ఇంకా పరీక్ష చరిత్ర లేదు',
  score: 'మార్కులు',
  submitted: 'సమర్పించారు',
  missed: 'తప్పిపోయారు',

  // Activity
  activityLog: 'కార్యకలాప నమోదు',
  lastDays: (n: number) => `చివరి ${n} రోజులు`,
  noActivity: 'కార్యకలాపం నమోదు కాలేదు',
  sessions: 'సెషన్‌లు',
  minutes: 'నిమిషాలు',

  // AI Chats
  aiChatHistory: 'AI చాట్ చరిత్ర',
  noChats: 'ఇంకా చాట్ సెషన్‌లు లేవు',

  // Result sign-off modal
  signoffTitle: 'సంతకం అవసరం',
  signoffHint: 'ఈ ఫలితాలను ధృవీకరించడానికి మీ పేరు నమోదు చేయండి',
  saving: 'సేవ్ అవుతున్నది...',
}

export const TRANSLATIONS = { en, te }
