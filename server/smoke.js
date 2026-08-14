import { acceptSuggested } from "./setup.js";
import { ask } from "./agent.js";

const questions = [
  "Find all customers who have spent more than $400 in the past 30 days, along with the list of purchases (invoices).",
  "Create a chart of spending trends monthly for the last 12 months with 3 lines: Sales, Postage (money customers spent on postage through us), and Outside Sales.",
];

acceptSuggested();

for (const question of questions) {
  console.log("\n===", question.slice(0, 80), "===");
  const result = await ask(question, {
    skipInsight: true,
    onEvent: (type, data) => {
      if (type === "status") console.log(" ", data.message);
      if (type === "plan") console.log(" SQL source:", data.model, "\n", data.sql.slice(0, 200));
    },
  });
  console.log(" rows:", result.rowCount, "chart:", Boolean(result.chart), "title:", result.title);
  console.log(" first row:", JSON.stringify(result.rows[0]));
  console.log(" insight:", result.insight.slice(0, 240));
}
