package store

import "context"

// Overview carries the structure used by the learning, review, and records
// pages. Question text and exercise media are only needed by the catalog.
type Overview struct {
	Subjects []OverviewSubject `json:"subjects"`
}

type OverviewSubject struct {
	ID      string         `json:"id"`
	Title   string         `json:"title"`
	Theme   string         `json:"theme,omitempty"`
	Icon    string         `json:"icon,omitempty"`
	Artwork string         `json:"artwork,omitempty"`
	Units   []OverviewUnit `json:"units"`
}

type OverviewUnit struct {
	ID        string             `json:"id"`
	Title     string             `json:"title"`
	Questions []OverviewQuestion `json:"questions"`
}

type OverviewQuestion struct {
	ID       string `json:"id"`
	Required bool   `json:"required"`
}

const overviewSQL = `
SELECT s.id, s.title, s.theme, s.icon, s.artwork, u.id, u.title, q.id, q.required` +
	publishedQuestionsSQL

func (s *Store) Overview(ctx context.Context) (Overview, error) {
	rows, err := s.db.QueryContext(ctx, overviewSQL)
	if err != nil {
		return Overview{}, err
	}
	defer rows.Close()

	overview := Overview{Subjects: []OverviewSubject{}}
	for rows.Next() {
		var subject OverviewSubject
		var unit OverviewUnit
		var question OverviewQuestion
		if err := rows.Scan(&subject.ID, &subject.Title, &subject.Theme, &subject.Icon, &subject.Artwork,
			&unit.ID, &unit.Title, &question.ID, &question.Required); err != nil {
			return Overview{}, err
		}

		if n := len(overview.Subjects); n == 0 || overview.Subjects[n-1].ID != subject.ID {
			overview.Subjects = append(overview.Subjects, subject)
		}
		lastSubject := &overview.Subjects[len(overview.Subjects)-1]
		if n := len(lastSubject.Units); n == 0 || lastSubject.Units[n-1].ID != unit.ID {
			lastSubject.Units = append(lastSubject.Units, unit)
		}
		lastUnit := &lastSubject.Units[len(lastSubject.Units)-1]
		lastUnit.Questions = append(lastUnit.Questions, question)
	}
	if err := rows.Err(); err != nil {
		return Overview{}, err
	}
	return overview, nil
}
