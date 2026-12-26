use std::sync::OnceLock;

use rmcp::model::Tool;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct ToolSpecFile {
    public: Vec<Tool>,
    admin: Vec<Tool>,
}

fn specs() -> &'static ToolSpecFile {
    static SPECS: OnceLock<ToolSpecFile> = OnceLock::new();
    SPECS.get_or_init(|| {
        serde_json::from_str(include_str!("../assets/tool-specs.json"))
            .expect("generated tool specifications are valid MCP tools")
    })
}

pub fn public_specs() -> Vec<Tool> {
    specs().public.clone()
}

pub fn visible_specs(admin: bool) -> Vec<Tool> {
    if admin {
        specs()
            .public
            .iter()
            .chain(specs().admin.iter())
            .cloned()
            .collect()
    } else {
        public_specs()
    }
}

pub fn find_visible_tool(admin: bool, name: &str) -> Option<Tool> {
    visible_specs(admin)
        .into_iter()
        .find(|tool| tool.name == name)
}

pub fn is_visible_tool(admin: bool, name: &str) -> bool {
    find_visible_tool(admin, name).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_callers_see_the_fourteen_public_tools_in_order() {
        let names = public_specs()
            .into_iter()
            .map(|tool| tool.name.into_owned())
            .collect::<Vec<_>>();
        assert_eq!(
            names,
            [
                "search_funding",
                "analyze_company",
                "recommend",
                "builder_bundle",
                "funding_report",
                "get_account_state",
                "get_funding_updates",
                "draft_outreach",
                "share_report",
                "suggest_opportunity",
                "submit_feedback",
                "update_delivery_preferences",
                "create_checkout",
                "get_billing_status",
            ]
        );
    }

    #[test]
    fn admin_callers_see_the_three_admin_tools_after_the_public_tools() {
        let names = visible_specs(true)
            .into_iter()
            .map(|tool| tool.name.into_owned())
            .collect::<Vec<_>>();
        assert_eq!(names.len(), 17);
        assert_eq!(
            &names[14..],
            [
                "admin_create_invites",
                "admin_list_applications",
                "admin_whitelist_candidate"
            ]
        );
        assert!(!is_visible_tool(false, "admin_create_invites"));
        assert!(is_visible_tool(true, "admin_create_invites"));
    }

    #[test]
    fn generated_specs_survive_mcp_serialization_without_schema_loss() {
        let source: serde_json::Value =
            serde_json::from_str(include_str!("../assets/tool-specs.json")).unwrap();
        let first_source = &source["public"][0];
        let first = serde_json::to_value(&public_specs()[0]).unwrap();
        assert_eq!(first["name"], first_source["name"]);
        assert_eq!(first["description"], first_source["description"]);
        assert_eq!(first["inputSchema"], first_source["inputSchema"]);
        assert!(first.get("outputSchema").is_none());
    }
}
