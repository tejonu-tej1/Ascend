export interface MCQQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  correctIndex: number;
  revisionNote: string;
}

export interface SkillLevelDef {
  level: number;
  title: string;
  lessonSummary: string;
  keyPoints: string[];
  practicePrompt: string;
  openRubricQuestion: string;
  openRubricFocus: string;
  projectIdea: string;
  resourceLabel: string;
  resourceUrl: string;
  questions: MCQQuestion[];
}

export interface SkillTrack {
  id: 'python' | 'sql' | 'communication';
  name: string;
  description: string;
  levels: SkillLevelDef[];
}

export const SKILL_CATALOG: SkillTrack[] = [
  {
    id: 'python',
    name: 'Python',
    description: 'Core programming, data structures, functions, and clean problem solving.',
    levels: [
      {
        level: 1,
        title: 'Foundations & Data Types',
        lessonSummary:
          'Variables bind names to objects. Lists are ordered and mutable, tuples are immutable, and dictionaries map unique keys to values in O(1) average lookup time.',
        keyPoints: [
          'Use lists for ordered, changeable sequences; tuples for fixed records.',
          'Dictionaries give fast key-value lookups.',
          'Use `elif` chains instead of nested `if` blocks for readability.',
        ],
        practicePrompt:
          'Write a short snippet that counts word frequencies in a sentence using a dictionary.',
        openRubricQuestion:
          'Explain when you would choose a Python tuple or set instead of a list, with one practical example for each.',
        openRubricFocus: 'mutability, uniqueness, O(1) membership, clear examples',
        projectIdea: 'CLI Expense Categorizer using dictionaries and JSON storage',
        resourceLabel: 'Official Python Tutorial — Data Structures',
        resourceUrl: 'https://docs.python.org/3/tutorial/datastructures.html',
        questions: [
          {
            id: 'py-1-1',
            topic: 'Mutability',
            question: 'Which Python data type is immutable?',
            options: ['list', 'dict', 'tuple', 'set'],
            correctIndex: 2,
            revisionNote: 'Tuples cannot be modified in place after creation, unlike lists, dicts, and sets.',
          },
          {
            id: 'py-1-2',
            topic: 'Dictionaries',
            question: 'What is the average time complexity of checking `key in my_dict`?',
            options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
            correctIndex: 0,
            revisionNote: 'Python dictionaries use hash tables, giving O(1) average lookup time.',
          },
          {
            id: 'py-1-3',
            topic: 'Slicing',
            question: 'What does `[10, 20, 30, 40][1:3]` return?',
            options: ['[10, 20]', '[20, 30]', '[20, 30, 40]', '[10, 30]'],
            correctIndex: 1,
            revisionNote: 'Python slices are start-inclusive and stop-exclusive: index 1 and 2.',
          },
          {
            id: 'py-1-4',
            topic: 'Sets',
            question: 'Which collection automatically removes duplicate items?',
            options: ['list', 'tuple', 'set', 'range'],
            correctIndex: 2,
            revisionNote: 'A set stores only unique hashable elements.',
          },
          {
            id: 'py-1-5',
            topic: 'Strings',
            question: 'What happens if you try `s = "hi"; s[0] = "H"`?',
            options: ['Changes s to "Hi"', 'Raises TypeError', 'Creates a list', 'Returns None'],
            correctIndex: 1,
            revisionNote: 'Strings are immutable in Python; item assignment raises a TypeError.',
          },
        ],
      },
      {
        level: 2,
        title: 'Functions, Errors & Clean Code',
        lessonSummary:
          'Well-designed functions do one clear task, use default parameters safely (never mutable defaults like `[]`), and handle exceptions specifically.',
        keyPoints: [
          'Avoid mutable default arguments (`def f(items=None)` instead of `items=[]`).',
          'Catch specific exceptions (`ValueError`, `KeyError`), not bare `except:`.',
          'Use list comprehensions for concise, readable transformations.',
        ],
        practicePrompt:
          'Refactor a loop that parses string numbers into a safe function with `try/except ValueError`.',
        openRubricQuestion:
          'Why is `def add(item, bucket=[]):` considered a bug in Python, and how do you fix it?',
        openRubricFocus: 'default argument evaluated once at definition time, shared state, fix using None',
        projectIdea: 'CSV Grade Analyzer with robust input validation',
        resourceLabel: 'Official Python Tutorial — Control Flow & Functions',
        resourceUrl: 'https://docs.python.org/3/tutorial/controlflow.html',
        questions: [
          {
            id: 'py-2-1',
            topic: 'Default Arguments',
            question: 'When are default parameter values evaluated in Python?',
            options: ['On every call', 'Once at function definition', 'At program exit', 'Only on errors'],
            correctIndex: 1,
            revisionNote: 'Default values are evaluated once when `def` runs, so mutable defaults persist across calls.',
          },
          {
            id: 'py-2-2',
            topic: 'Exceptions',
            question: 'Which exception handling block is best practice?',
            options: ['except: pass', 'except ValueError as e:', 'try without except', 'ignore errors globally'],
            correctIndex: 1,
            revisionNote: 'Always catch specific exceptions so unexpected bugs are not hidden.',
          },
          {
            id: 'py-2-3',
            topic: 'Comprehensions',
            question: 'What does `[x * 2 for x in range(3)]` evaluate to?',
            options: ['[0, 2, 4]', '[2, 4, 6]', '[1, 2, 3]', '[0, 1, 2]'],
            correctIndex: 0,
            revisionNote: '`range(3)` yields 0, 1, 2 — doubling gives [0, 2, 4].',
          },
          {
            id: 'py-2-4',
            topic: 'Context Managers',
            question: 'Why should files be opened using `with open(...) as f:`?',
            options: ['Makes files smaller', 'Ensures automatic closing', 'Skips permissions', 'Enables async'],
            correctIndex: 1,
            revisionNote: 'The `with` context manager guarantees the file closes even if an error occurs.',
          },
        ],
      },
    ],
  },
  {
    id: 'sql',
    name: 'SQL',
    description: 'Querying, filtering, joins, aggregations, and real relational thinking.',
    levels: [
      {
        level: 1,
        title: 'SELECT, WHERE & GROUP BY',
        lessonSummary:
          'SQL queries filter rows before grouping (`WHERE`), aggregate rows with `GROUP BY`, and filter aggregated groups with `HAVING`.',
        keyPoints: [
          'WHERE filters individual rows; HAVING filters grouped results.',
          'Use ORDER BY + LIMIT to fetch top-N results deterministically.',
          'Handle NULLs using `IS NULL`, never `= NULL`.',
        ],
        practicePrompt:
          'Write a query returning departments with more than 5 students ordered by count descending.',
        openRubricQuestion:
          'Explain the difference between `WHERE` and `HAVING` in SQL using a simple student-marks example.',
        openRubricFocus: 'row-level before grouping vs aggregate-level after grouping, accurate example',
        projectIdea: 'Student Placement Analytics SQL Notebook',
        resourceLabel: 'PostgreSQL Tutorial — Querying a Table',
        resourceUrl: 'https://www.postgresql.org/docs/current/tutorial-select.html',
        questions: [
          {
            id: 'sql-1-1',
            topic: 'WHERE vs HAVING',
            question: 'Which clause filters groups created by `GROUP BY`?',
            options: ['WHERE', 'HAVING', 'ORDER BY', 'DISTINCT'],
            correctIndex: 1,
            revisionNote: '`WHERE` filters rows before grouping; `HAVING` filters groups after aggregation.',
          },
          {
            id: 'sql-1-2',
            topic: 'NULL handling',
            question: 'How do you check if a column `email` has no value in SQL?',
            options: ['email = NULL', 'email == NULL', 'email IS NULL', 'email EMPTY'],
            correctIndex: 2,
            revisionNote: 'Always use `IS NULL` or `IS NOT NULL` because NULL represents an unknown value.',
          },
          {
            id: 'sql-1-3',
            topic: 'Aggregations',
            question: 'What does `COUNT(*)` count?',
            options: ['Only non-NULL primary keys', 'Total rows including NULLs', 'Distinct rows', 'Numeric columns'],
            correctIndex: 1,
            revisionNote: '`COUNT(*)` counts every row in the group regardless of NULL values.',
          },
          {
            id: 'sql-1-4',
            topic: 'Ordering',
            question: 'Which keyword sorts results from highest to lowest?',
            options: ['ASC', 'DESC', 'DOWN', 'REVERSE'],
            correctIndex: 1,
            revisionNote: 'Use `ORDER BY column DESC` for descending order.',
          },
        ],
      },
      {
        level: 2,
        title: 'Joins & Subqueries',
        lessonSummary:
          'Joins combine related tables using keys. `INNER JOIN` returns matching rows only, while `LEFT JOIN` keeps all rows from the left table and fills unmatched right columns with NULL.',
        keyPoints: [
          'Use `LEFT JOIN` when you want to keep unmatched records (e.g., students with 0 exams).',
          'Qualify column names with table aliases to avoid ambiguity.',
          'Check join keys for duplicates so aggregations are not accidentally multiplied.',
        ],
        practicePrompt:
          'Write a query listing all students and their latest exam score, including students who have not taken an exam yet.',
        openRubricQuestion:
          'When would you choose a `LEFT JOIN` over an `INNER JOIN`? Give a clear example involving students and internships.',
        openRubricFocus: 'preserving unmatched left rows, NULLs for missing right rows, accurate example',
        projectIdea: 'Relational Course & Exam Progress Dashboard in PostgreSQL',
        resourceLabel: 'PostgreSQL Tutorial — Joins Between Tables',
        resourceUrl: 'https://www.postgresql.org/docs/current/tutorial-join.html',
        questions: [
          {
            id: 'sql-2-1',
            topic: 'LEFT JOIN',
            question: 'You want ALL students, even those with zero exam attempts. Which join?',
            options: ['INNER JOIN', 'LEFT JOIN', 'CROSS JOIN', 'NATURAL JOIN'],
            correctIndex: 1,
            revisionNote: 'A `LEFT JOIN` preserves every row from the left table (`students`).',
          },
          {
            id: 'sql-2-2',
            topic: 'INNER JOIN',
            question: 'What does an `INNER JOIN` return?',
            options: [
              'All rows from both tables',
              'Only rows matching the join condition in both tables',
              'Only unmatched rows',
              'Duplicate rows only',
            ],
            correctIndex: 1,
            revisionNote: '`INNER JOIN` returns only rows that match in both tables.',
          },
          {
            id: 'sql-2-3',
            topic: 'Join Filtering',
            question: 'In a LEFT JOIN, where should a filter on the right table usually go to keep unmatched left rows?',
            options: ['In the ON clause', 'In ORDER BY', 'In GROUP BY', 'In LIMIT'],
            correctIndex: 0,
            revisionNote: 'Filtering the right table in `WHERE` turns a LEFT JOIN into an INNER JOIN unless placed in `ON` or checking `IS NULL`.',
          },
          {
            id: 'sql-2-4',
            topic: 'Unmatched Rows',
            question: 'After `students s LEFT JOIN exams e ON s.id = e.student_id`, how do you find students with NO exams?',
            options: ['WHERE e.id = 0', 'WHERE e.id IS NULL', 'WHERE s.id IS NULL', 'HAVING COUNT(s.id) = 0'],
            correctIndex: 1,
            revisionNote: 'Unmatched rows from the right table produce NULLs, so `WHERE e.id IS NULL` finds them.',
          },
        ],
      },
    ],
  },
  {
    id: 'communication',
    name: 'Communication',
    description: 'Clear structured explanations, STAR storytelling, and technical clarity.',
    levels: [
      {
        level: 1,
        title: 'Structured Answers (STAR Method)',
        lessonSummary:
          'Strong interview and project answers follow a crisp structure: Situation, Task, Action, and Result — focusing on what *you* actually did and what changed.',
        keyPoints: [
          'Keep Situation & Task brief (20%); spend most time on Action (60%) and Result (20%).',
          'Say "I" for actions you personally completed.',
          'Quantify results only when you know the real number — never invent stats.',
        ],
        practicePrompt:
          'Describe one project challenge in 4 sentences using Situation, Task, Action, and Result.',
        openRubricQuestion:
          'Rewrite a vague statement ("We worked on a website and it was good") into a clear STAR-style mini-answer.',
        openRubricFocus: 'clear context, specific personal action, honest measurable or observable result',
        projectIdea: 'One-Page Project Story Bank (3 STAR stories for interviews)',
        resourceLabel: 'MIT Communication Lab — Concise Technical Explanations',
        resourceUrl: 'https://mitcommlab.mit.edu/',
        questions: [
          {
            id: 'com-1-1',
            topic: 'STAR Structure',
            question: 'What does the "A" stand for in the STAR method?',
            options: ['Answer', 'Action', 'Approachability', 'Analysis'],
            correctIndex: 1,
            revisionNote: 'STAR stands for Situation, Task, Action, Result.',
          },
          {
            id: 'com-1-2',
            topic: 'Clarity',
            question: 'Which part of a STAR answer should receive the most time?',
            options: ['Situation', 'Action', 'Background history', 'Team introductions'],
            correctIndex: 1,
            revisionNote: 'Interviewers care most about the specific Actions you took.',
          },
          {
            id: 'com-1-3',
            topic: 'Honesty',
            question: 'If you do not know exact impact metrics for a project, what should you do?',
            options: [
              'Estimate a big percentage',
              'State the real observable outcome honestly',
              'Skip the result completely',
              'Claim the team lead’s metric',
            ],
            correctIndex: 1,
            revisionNote: 'Never invent metrics — describe the genuine outcome clearly and honestly.',
          },
          {
            id: 'com-1-4',
            topic: 'Ownership',
            question: 'Why is saying "I built X" better than "We did everything" when explaining your contribution?',
            options: [
              'Sounds arrogant',
              'Clarifies your actual personal contribution',
              'Is shorter',
              'Replaces testing',
            ],
            correctIndex: 1,
            revisionNote: 'Interviewers need to distinguish your individual work from the rest of the team.',
          },
        ],
      },
    ],
  },
];

export function findSkillTrack(skillId: string): SkillTrack | undefined {
  return SKILL_CATALOG.find((s) => s.id === skillId);
}

export function findSkillLevel(skillId: string, level: number): SkillLevelDef | undefined {
  return findSkillTrack(skillId)?.levels.find((l) => l.level === level);
}
