//! Scope and live review against the plugin's own output (`fixtures/goldens/scope.json`, written
//! by `scripts/make-goldens.py` from `fixtures/scope-cases.json`).

use queskat_core::briefs::parse_briefs;
use queskat_core::disclosure::Lang;
use queskat_core::personas::Party;
use queskat_core::scope::{is_empty_plan, numbered_text, parse_check, parse_scope, scope_check_system, scope_progress, Checked, WORDS_PER_PAGE};
use queskat_core::watch::{parse_hints, watch_excerpt, watch_system, PAUSE_MS, WATCH_DEFAULT};
use queskat_core::words::Paragraph;
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn read(relative: &str) -> String {
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures").join(relative);
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn load(relative: &str) -> Value {
    serde_json::from_str(&read(relative)).unwrap()
}

/// Numbers compare by value, to twelve decimal places: JavaScript writes 3000 where Rust's float
/// is 3000.0, and reading a long decimal back from JSON may be off in its last digit.
fn plain(value: &Value) -> Value {
    match value {
        Value::Number(n) => json!((n.as_f64().unwrap() * 1e12).round() / 1e12),
        Value::Array(items) => items.iter().map(plain).collect(),
        Value::Object(fields) => fields.iter().map(|(k, v)| (k.clone(), plain(v))).collect::<serde_json::Map<_, _>>().into(),
        other => other.clone(),
    }
}

fn same(ours: impl serde::Serialize, golden: &Value, what: &str) {
    let ours = plain(&serde_json::to_value(ours).unwrap());
    assert_eq!(ours, plain(golden), "{what}");
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_else(|| panic!("no text {key:?} in {value}"))
}

#[test]
fn a_plan_is_read_from_scope_md_as_the_plugin_reads_it() {
    let (cases, goldens) = (load("scope-cases.json"), load("goldens/scope.json"));
    for (name, plan) in cases["plans"].as_object().unwrap() {
        let plan = parse_scope(plan.as_str().unwrap());
        same(&plan, &goldens["plans"][name], name);
        assert_eq!(json!(is_empty_plan(&plan)), goldens["isEmpty"][name], "is {name} empty");
    }
    same(WORDS_PER_PAGE, &goldens["wordsPerPage"], "words per page");
}

#[test]
fn progress_is_measured_as_the_plugin_measures_it() {
    let (cases, goldens) = (load("scope-cases.json"), load("goldens/scope.json"));
    for (case, golden) in cases["progress"].as_array().unwrap().iter().zip(goldens["progress"].as_array().unwrap()) {
        let plan = parse_scope(text(&cases["plans"], text(case, "plan")));
        let document = case["text"].as_str().map(String::from).unwrap_or_else(|| read(&format!("documents/{}", text(case, "document"))));
        let checked: BTreeMap<String, Checked> = serde_json::from_value(case["checked"].clone()).unwrap();
        let today = case["today"].as_str().unwrap_or(text(&cases, "today"));
        same(scope_progress(&plan, &document, queskat_core::words::Format::Markdown, &checked, case["checkedAt"].as_str(), today), golden, text(case, "name"));
    }
}

#[test]
fn a_point_check_is_asked_and_read_as_the_plugin_does() {
    let (cases, goldens) = (load("scope-cases.json"), load("goldens/scope.json"));
    for (i, case) in cases["check"].as_array().unwrap().iter().enumerate() {
        same(parse_check(text(case, "text"), case["count"].as_u64().unwrap() as usize), &goldens["check"][i], &format!("check {i}"));
    }
    for (i, case) in cases["numbered"].as_array().unwrap().iter().enumerate() {
        let files: Vec<(&str, &str)> = case["files"].as_array().unwrap().iter().map(|f| (text(f, "file"), text(f, "text"))).collect();
        assert_eq!(json!(numbered_text(&files, case["maxChars"].as_u64().unwrap() as usize)), goldens["numbered"][i], "numbered {i}");
    }
    assert_eq!(json!(scope_check_system(Some(Lang::En), None)), goldens["checkSystem"]["en"]);
    assert_eq!(json!(scope_check_system(Some(Lang::De), None)), goldens["checkSystem"]["de"]);
    // the editor does not know the manuscript's language and asks for it
    let ours = scope_check_system(None, Some("thesis.md"));
    assert!(ours.contains("Write the notes in the language of the manuscript.") && ours.contains("\"where\": \"thesis.md:42\"") && !ours.contains("main.tex"));
}

#[test]
fn live_review_is_asked_and_read_as_the_plugin_does() {
    let (cases, goldens, party) = (load("scope-cases.json"), load("goldens/scope.json"), Party::default());
    assert_eq!(json!(WATCH_DEFAULT), goldens["watchDefault"]);
    assert_eq!(json!(PAUSE_MS), goldens["pauseMs"]);
    let ids = |case: &Value| -> Vec<String> { case["personas"].as_array().unwrap().iter().map(|id| id.as_str().unwrap().to_string()).collect() };
    for (i, case) in cases["hints"].as_array().unwrap().iter().enumerate() {
        let ids = ids(case);
        same(parse_hints(text(case, "text"), &ids.iter().map(String::as_str).collect::<Vec<_>>()), &goldens["hints"][i], &format!("hints {i}"));
    }
    for (i, case) in cases["excerpt"].as_array().unwrap().iter().enumerate() {
        let parts: Vec<(String, Vec<Paragraph>)> = case["parts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|part| {
                let changed = part["changed"].as_array().unwrap().iter().map(|p| Paragraph {
                    start: p["start"].as_u64().unwrap() as usize,
                    end: p["end"].as_u64().unwrap() as usize,
                    text: text(p, "text").to_string(),
                });
                (text(part, "file").to_string(), changed.collect())
            })
            .collect();
        let parts: Vec<(&str, &[Paragraph])> = parts.iter().map(|(file, changed)| (file.as_str(), changed.as_slice())).collect();
        assert_eq!(json!(watch_excerpt(&parts, case["maxChars"].as_u64().unwrap() as usize)), goldens["excerpt"][i], "excerpt {i}");
    }
    for (i, case) in cases["system"].as_array().unwrap().iter().enumerate() {
        let ids = ids(case);
        let personas: Vec<_> = ids.iter().map(|id| party.by_id(id).unwrap()).collect();
        let language = if text(case, "language") == "de" { Lang::De } else { Lang::En };
        // the editor names itself (QuesKat) where the plugin names itself (CoWriting); the rest is the plugin's byte for byte
        let system = watch_system(&personas, Some(language), text(case, "profile"), &parse_briefs(text(case, "briefs"), &party)).replace("of QuesKat,", "of CoWriting,");
        assert_eq!(json!(system), goldens["system"][i], "system {i}");
    }
}

#[test]
fn a_plan_written_from_its_fields_reads_back_as_the_same_plan() {
    use queskat_core::disclosure::Lang;
    use queskat_core::scope::{fields_hold, is_german, parse_scope, write_scope, PlanPoint, PlanSection, ScopePlan, Stage};
    let plan = ScopePlan {
        goal: "Show that walking breaks help.".into(),
        words: Some(3000.0),
        figures: Some(2.0),
        tables: None,
        references: Some(25.0),
        deadline: Some("2027-03-31".into()),
        sections: vec![
            PlanSection { name: "Introduction".into(), target: Some(500.0), stage: Some(Stage::Draft) },
            PlanSection { name: "Methods".into(), target: None, stage: Some(Stage::Final) },
            PlanSection { name: "Results".into(), target: Some(800.0), stage: None },
            PlanSection { name: "Open".into(), target: None, stage: None },
        ],
        points: vec![
            PlanPoint { text: "The sample is described".into(), section: Some("Methods".into()), is_ticked: true },
            PlanPoint { text: "Breaks help (a little)".into(), section: None, is_ticked: false },
        ],
    };
    for lang in [Lang::En, Lang::De] {
        let text = write_scope(&plan, lang);
        assert_eq!(parse_scope(&text), plan, "{text}");
        assert!(fields_hold(&text), "{text}");
        assert_eq!(is_german(&text), lang == Lang::De);
    }
    assert!(write_scope(&plan, Lang::En).contains("- Introduction: 500, draft\n- Methods: final\n- Results: 800\n- Open:\n"));
    assert!(write_scope(&plan, Lang::De).contains("## Kernaussagen\n- [x] The sample is described (Methods)\n"));

    // an empty plan is the form an author starts from, and says nothing yet
    let empty = write_scope(&ScopePlan::default(), Lang::En);
    assert_eq!(parse_scope(&empty), ScopePlan::default());
    assert!(empty.contains("- Words: \n") && empty.contains("## Points\n"));
    // what would break the form when read is left out: rows without a name, a colon in a name, line breaks
    let odd = ScopePlan {
        sections: vec![PlanSection { name: " ".into(), target: Some(5.0), stage: None }, PlanSection { name: "Part 1: Aim".into(), target: Some(10.0), stage: None }],
        points: vec![PlanPoint { text: "two\nlines".into(), section: Some("Nowhere".into()), is_ticked: false }],
        ..Default::default()
    };
    let read = parse_scope(&write_scope(&odd, Lang::En));
    assert_eq!(read.sections, [PlanSection { name: "Part 1 Aim".into(), target: Some(10.0), stage: None }]);
    assert_eq!(read.points, [PlanPoint { text: "two lines".into(), section: None, is_ticked: false }]);
}

#[test]
fn a_plan_with_more_than_the_fields_hold_is_edited_as_text() {
    use queskat_core::scope::fields_hold;
    assert!(fields_hold(""));
    assert!(fields_hold("## Goal\nTwo sentences.\nOn two lines.\n\n## Targets\n- Words: 3000\n- Deadline:\n\n## Sections\n- Methods: 800, draft\n\n## Points\n- [x] Said\n"));
    assert!(fields_hold("## Ziel\nKurz.\n\n## Umfang\n- Wörter: 3 000\n- Abgabe: 2027-03-31\n"));
    // a comment, a heading of the author's own, loose text outside the goal, a target the fields do not have
    assert!(!fields_hold("## Goal\nShort.\n<!-- ask Lee -->\n"));
    assert!(!fields_hold("## Goal\nShort.\n\n## Notes to myself\n- later\n"));
    assert!(!fields_hold("## Goal\nShort.\n\n## Sections\nMethods come first.\n"));
    assert!(!fields_hold("## Targets\n- Pages: 12\n"));
    assert!(!fields_hold("A plan without any heading.\n"));
}
