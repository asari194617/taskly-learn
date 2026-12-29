package integration

import (
	"slices"
	"testing"

	"github.com/asari194617/taskly-learn/internal/store"
)

func TestIntegrationEngineeringCourses(t *testing.T) {
	_, db := start(t, originToken)
	s := store.New(db)
	catalog, err := s.Catalog(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"electric-circuits-2b", "applied-math-1b", "physics-1b"} {
		t.Run(id, func(t *testing.T) {
			i := slices.IndexFunc(catalog.Subjects, func(subject store.Subject) bool { return subject.ID == id })
			if i < 0 {
				t.Fatal("missing course")
			}
			course := catalog.Subjects[i]
			if course.Artwork == "" || len(course.Units) != 10 {
				t.Fatalf("expected artwork and 10 units, got %q and %d", course.Artwork, len(course.Units))
			}
			for _, unit := range course.Units {
				if len(unit.Questions) != 6 || unit.Questions[0].Figure == nil {
					t.Errorf("%s: expected 6 questions starting with a diagram", unit.ID)
				}
				for j, q := range unit.Questions {
					// TestIntegrationChoiceQuestions checks the choices against the model answer.
					if q.Required != (j < 4) || !q.GeneralChoice || q.Format != "reading" || len(q.Options) != 4 {
						t.Errorf("%s: unexpected exercise type or required status", q.ID)
					}
					if q.Prompt == "" || q.Passage == "" || q.Hint == "" || (q.Figure != nil && q.Figure.Alt == "") {
						t.Errorf("%s: incomplete exercise or missing diagram description", q.ID)
					}
					solution, err := s.Solution(t.Context(), q.ID)
					if err != nil || solution.Explanation == "" {
						t.Errorf("%s: missing explanation or solution error: %v", q.ID, err)
					}
				}
			}
		})
	}
}
