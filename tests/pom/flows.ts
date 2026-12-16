import { type Page } from "@playwright/test";
import { AuthPage } from "./auth.page";
import { IssueListPage } from "./issue-list.page";
import { ProjectsPage } from "./projects.page";
import { ownerCredentials, uniqueProjectKey } from "./utils";

export async function signInAndCreateProject(page: Page, prefix = "T") {
  const credentials = ownerCredentials();
  const key = uniqueProjectKey(prefix);
  const name = `E2E ${key}`;
  const auth = new AuthPage(page);
  const projects = new ProjectsPage(page);
  const issues = new IssueListPage(page);

  await auth.goto();
  await auth.signInSuccessfully(credentials.email, credentials.password);
  await projects.createProject(name, key);
  return { key, name, auth, projects, issues };
}
