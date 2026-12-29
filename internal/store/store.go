// Package store reads the lesson catalog and stores per-account learning progress.
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// Catalog is safe to serve before the learner has answered a question.
type Catalog struct {
	Subjects []Subject `json:"subjects"`
}

type Subject struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Units   []Unit `json:"units"`
	Theme   string `json:"theme,omitempty"`
	Icon    string `json:"icon,omitempty"`
	Artwork string `json:"artwork,omitempty"`
}

type Unit struct {
	ID         string           `json:"id"`
	Title      string           `json:"title"`
	Vocabulary []VocabularyTerm `json:"vocabulary,omitempty"`
	Questions  []Question       `json:"questions"`
}

type VocabularyTerm struct {
	Term    string   `json:"term"`
	Meaning string   `json:"meaning"`
	Forms   []string `json:"forms,omitempty"`
}

type Question struct {
	Exercise
	ID            string  `json:"id"`
	Prompt        string  `json:"prompt"`
	Hint          string  `json:"hint"`
	Required      bool    `json:"required"`
	GeneralChoice bool    `json:"generalChoice,omitempty"`
	Figure        *Figure `json:"figure,omitempty"`
}

type Figure struct {
	Src string `json:"src"`
	Alt string `json:"alt"`
}

type Exercise struct {
	Format  string   `json:"format,omitempty"`
	Passage string   `json:"passage,omitempty"`
	Options []string `json:"options,omitempty"`
}

type Solution struct {
	Exercise
	Prompt       string
	Model        string
	Explanation  string
	Alternatives []string
}

type Store struct {
	db *sql.DB
}

func New(db *sql.DB) *Store {
	return &Store{db: db}
}

func (s *Store) Ping(ctx context.Context) error {
	return s.db.PingContext(ctx)
}

// Send vocabulary on the first visible question only. The indexed lookup
// depends on the unit alone, so MySQL can reuse it across that unit's rows.
const catalogSQL = `
SELECT s.id, s.title, u.id, u.title, q.id, q.prompt, q.hint, q.required,
       q.format, q.passage, COALESCE(q.options, 'null'),
       CASE WHEN q.position = (
           SELECT first_q.position
           FROM questions AS first_q
           JOIN answers AS model ON model.question_id = first_q.id AND model.position = 0
           WHERE first_q.unit_id = u.id
           ORDER BY first_q.position LIMIT 1
       ) THEN COALESCE(u.vocabulary, 'null') END AS vocabulary,
       s.theme, s.icon, s.artwork, q.general_choice, q.figure_src, q.figure_alt` +
	publishedQuestionsSQL

// The model-answer join hides unfinished questions and returns each question
// once, regardless of how many alternatives it has.
const publishedQuestionsSQL = `
FROM subjects AS s
JOIN units AS u ON u.subject_id = s.id
JOIN questions AS q ON q.unit_id = u.id
JOIN answers AS m ON m.question_id = q.id AND m.position = 0
ORDER BY s.position, u.position, q.position`

func (s *Store) Catalog(ctx context.Context) (Catalog, error) {
	rows, err := s.db.QueryContext(ctx, catalogSQL)
	if err != nil {
		return Catalog{}, err
	}
	defer rows.Close()

	catalog := Catalog{Subjects: []Subject{}}
	for rows.Next() {
		var subject Subject
		var unit Unit
		var question Question
		var options, vocabulary []byte
		var figure Figure
		if err := rows.Scan(&subject.ID, &subject.Title, &unit.ID, &unit.Title,
			&question.ID, &question.Prompt, &question.Hint, &question.Required,
			&question.Format, &question.Passage, &options, &vocabulary,
			&subject.Theme, &subject.Icon, &subject.Artwork, &question.GeneralChoice, &figure.Src, &figure.Alt); err != nil {
			return Catalog{}, err
		}
		if figure.Src != "" {
			question.Figure = &figure
		}
		if err := json.Unmarshal(options, &question.Options); err != nil {
			return Catalog{}, err
		}

		if n := len(catalog.Subjects); n == 0 || catalog.Subjects[n-1].ID != subject.ID {
			catalog.Subjects = append(catalog.Subjects, subject)
		}
		lastSubject := &catalog.Subjects[len(catalog.Subjects)-1]
		if n := len(lastSubject.Units); n == 0 || lastSubject.Units[n-1].ID != unit.ID {
			if err := json.Unmarshal(vocabulary, &unit.Vocabulary); err != nil {
				return Catalog{}, err
			}
			lastSubject.Units = append(lastSubject.Units, unit)
		}
		lastUnit := &lastSubject.Units[len(lastSubject.Units)-1]
		lastUnit.Questions = append(lastUnit.Questions, question)
	}
	if err := rows.Err(); err != nil {
		return Catalog{}, err
	}
	return catalog, nil
}

const solutionSQL = `
SELECT q.prompt, q.explanation, a.position, a.answer_text,
       q.format, q.passage, COALESCE(q.options, 'null')
FROM questions AS q
JOIN answers AS a ON a.question_id = q.id
WHERE q.id = ?
ORDER BY a.position`

// Solution returns sql.ErrNoRows for a missing question. A malformed answer
// set must never cause the first alternative to become the model answer.
func (s *Store) Solution(ctx context.Context, id string) (Solution, error) {
	rows, err := s.db.QueryContext(ctx, solutionSQL, id)
	if err != nil {
		return Solution{}, err
	}
	defer rows.Close()

	result := Solution{Alternatives: []string{}}
	var options []byte
	for rows.Next() {
		var position int
		var answer string
		if err := rows.Scan(&result.Prompt, &result.Explanation, &position, &answer,
			&result.Format, &result.Passage, &options); err != nil {
			return Solution{}, err
		}
		if position == 0 {
			result.Model = answer
		} else {
			result.Alternatives = append(result.Alternatives, answer)
		}
	}
	if err := rows.Err(); err != nil {
		return Solution{}, err
	}
	if result.Model == "" {
		if len(result.Alternatives) > 0 {
			return Solution{}, errors.New("question missing a model answer")
		}
		return Solution{}, sql.ErrNoRows
	}
	if err := json.Unmarshal(options, &result.Options); err != nil {
		return Solution{}, err
	}
	return result, nil
}
