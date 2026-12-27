package deploy_test

import (
	"os/exec"
	"strings"
	"testing"

	"github.com/asari194617/taskly-learn/internal/identity"
)

func checkAdminSub(t *testing.T, config string, wantOK bool) {
	t.Helper()
	cmd := exec.Command("awk", "-f", "admin-sub.awk")
	cmd.Env = []string{"LC_ALL=C"}
	cmd.Stdin = strings.NewReader(config)
	out, err := cmd.CombinedOutput()
	if len(out) != 0 {
		t.Fatal("preflight must not print configuration values")
	}
	if (err == nil) != wantOK || (!wantOK && cmd.ProcessState.ExitCode() != 1) {
		t.Fatalf("preflight returned %v, want success=%t", err, wantOK)
	}
}

func TestAdminSubjectPreflightMatchesAPI(t *testing.T) {
	t.Setenv("LEARN_SESSION_KEY", strings.Repeat("01", 32))
	t.Setenv("LEARN_ADMIN_EMAIL", "admin@example.test")
	for _, env := range []string{"production", "qa"} {
		t.Setenv("APP_ENV", env)
		input := "APP_ENV=" + env + "\n"
		checkAdminSub(t, input, env == "qa")
		for _, value := range []string{
			"", " ", "0", "01", "-1", "+1", "private", "1=2", "1", " 42 ",
			"18446744073709551615", "18446744073709551616", "100000000000000000000",
		} {
			t.Run(env+"/"+value, func(t *testing.T) {
				t.Setenv("LEARN_ADMIN_SUB", value)
				_, err := identity.New(nil, nil)
				checkAdminSub(t, input+"LEARN_ADMIN_SUB="+value+"\n", err == nil)
			})
		}
	}
}

func TestAdminSubjectPreflightRejectsAmbiguousConfig(t *testing.T) {
	for _, input := range []string{
		"LEARN_ADMIN_SUB=42\n",
		"APP_ENV=production\nAPP_ENV=qa\n",
		"APP_ENV=production\nLEARN_ADMIN_SUB=42\nLEARN_ADMIN_SUB=43\n",
	} {
		checkAdminSub(t, input, false)
	}
}
