use std::sync::OnceLock;

use regex::Regex;
use serde_json::{Map, Value};

pub(crate) fn validate(schema: &Map<String, Value>, instance: &Value) -> bool {
    valid_type(schema, instance)
        && valid_enum(schema, instance)
        && valid_object(schema, instance)
        && valid_array(schema, instance)
        && valid_string(schema, instance)
        && valid_number(schema, instance)
}

fn validate_nested(schema: &Value, instance: &Value) -> bool {
    schema
        .as_object()
        .is_some_and(|schema| validate(schema, instance))
}

fn valid_type(schema: &Map<String, Value>, instance: &Value) -> bool {
    match schema.get("type") {
        None => true,
        Some(Value::String(kind)) => type_matches(kind, instance),
        Some(Value::Array(kinds)) => kinds.iter().any(|kind| {
            kind.as_str()
                .is_some_and(|kind| type_matches(kind, instance))
        }),
        Some(_) => false,
    }
}

fn type_matches(kind: &str, instance: &Value) -> bool {
    match kind {
        "null" => instance.is_null(),
        "boolean" => instance.is_boolean(),
        "object" => instance.is_object(),
        "array" => instance.is_array(),
        "number" => instance.is_number(),
        "string" => instance.is_string(),
        "integer" => {
            instance.as_i64().is_some()
                || instance.as_u64().is_some()
                || instance
                    .as_f64()
                    .is_some_and(|number| number.is_finite() && number.fract() == 0.0)
        }
        _ => false,
    }
}

fn valid_enum(schema: &Map<String, Value>, instance: &Value) -> bool {
    match schema.get("enum") {
        None => true,
        Some(Value::Array(options)) => options.iter().any(|option| option == instance),
        Some(_) => false,
    }
}

fn valid_object(schema: &Map<String, Value>, instance: &Value) -> bool {
    let Some(object) = instance.as_object() else {
        return true;
    };
    let properties = match schema.get("properties") {
        None => None,
        Some(Value::Object(properties)) => Some(properties),
        Some(_) => return false,
    };
    if let Some(required) = schema.get("required") {
        let Some(required) = required.as_array() else {
            return false;
        };
        for key in required {
            let Some(key) = key.as_str() else {
                return false;
            };
            if !object.contains_key(key) {
                return false;
            }
        }
    }
    if let Some(properties) = properties {
        for (key, property_schema) in properties {
            if let Some(value) = object.get(key)
                && !validate_nested(property_schema, value)
            {
                return false;
            }
        }
    }
    match schema.get("additionalProperties") {
        None | Some(Value::Bool(true)) => true,
        Some(Value::Bool(false)) => object
            .keys()
            .all(|key| properties.is_some_and(|properties| properties.contains_key(key))),
        Some(_) => false,
    }
}

fn valid_array(schema: &Map<String, Value>, instance: &Value) -> bool {
    let Some(array) = instance.as_array() else {
        return true;
    };
    if let Some(max_items) = schema.get("maxItems") {
        let Some(max_items) = max_items.as_u64() else {
            return false;
        };
        if array.len() as u64 > max_items {
            return false;
        }
    }
    if let Some(items) = schema.get("items")
        && array.iter().any(|item| !validate_nested(items, item))
    {
        return false;
    }
    true
}

fn valid_string(schema: &Map<String, Value>, instance: &Value) -> bool {
    let Some(text) = instance.as_str() else {
        return true;
    };
    let length = text.chars().count() as u64;
    if let Some(min_length) = schema.get("minLength") {
        let Some(min_length) = min_length.as_u64() else {
            return false;
        };
        if length < min_length {
            return false;
        }
    }
    if let Some(max_length) = schema.get("maxLength") {
        let Some(max_length) = max_length.as_u64() else {
            return false;
        };
        if length > max_length {
            return false;
        }
    }
    if let Some(pattern) = schema.get("pattern") {
        let Some(pattern) = pattern.as_str() else {
            return false;
        };
        let Some(pattern) = schema_pattern(pattern) else {
            return false;
        };
        if !pattern.is_match(text) {
            return false;
        }
    }
    match schema.get("format") {
        None => true,
        Some(Value::String(format)) if format == "uuid" => uuid_regex().is_match(text),
        Some(_) => false,
    }
}

fn schema_pattern(pattern: &str) -> Option<Regex> {
    Regex::new(&format!("(?-u:{pattern})")).ok()
}

fn uuid_regex() -> &'static Regex {
    static UUID_REGEX: OnceLock<Regex> = OnceLock::new();
    UUID_REGEX.get_or_init(|| {
        Regex::new(r"^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-4[0-9A-Fa-f]{3}-[89ABab][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}$")
            .expect("the UUID regex is valid")
    })
}

fn valid_number(schema: &Map<String, Value>, instance: &Value) -> bool {
    let Some(number) = instance.as_f64() else {
        return true;
    };
    if !number.is_finite() {
        return false;
    }
    if let Some(minimum) = schema.get("minimum") {
        let Some(minimum) = minimum.as_f64() else {
            return false;
        };
        if number < minimum {
            return false;
        }
    }
    if let Some(maximum) = schema.get("maximum") {
        let Some(maximum) = maximum.as_f64() else {
            return false;
        };
        if number > maximum {
            return false;
        }
    }
    if let Some(exclusive_minimum) = schema.get("exclusiveMinimum") {
        let Some(exclusive_minimum) = exclusive_minimum.as_f64() else {
            return false;
        };
        if number <= exclusive_minimum {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn object_schema(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn integer_union_enum_unicode_and_pattern_semantics_match_json_schema() {
        let integer = object_schema(json!({"type":"integer"}));
        assert!(validate(&integer, &json!(5.0)));
        assert!(validate(&integer, &json!(5)));
        assert!(!validate(&integer, &json!(5.5)));
        assert!(!validate(&integer, &json!("5")));

        let amount =
            object_schema(json!({"type":["number","null"],"exclusiveMinimum":0,"maximum":10}));
        assert!(validate(&amount, &Value::Null));
        assert!(validate(&amount, &json!(0.5)));
        assert!(!validate(&amount, &json!(0)));
        assert!(!validate(&amount, &json!(11)));
        assert!(!validate(&amount, &json!("1")));

        let enum_only = object_schema(json!({"enum":["Grant","VC"]}));
        assert!(validate(&enum_only, &json!("Grant")));
        assert!(!validate(&enum_only, &json!("grant")));
        assert!(!validate(&enum_only, &Value::Null));

        let text = object_schema(json!({"type":"string","maxLength":2}));
        assert!(validate(&text, &json!("😀😀")));
        assert!(!validate(&text, &json!("😀😀😀")));

        let digits = object_schema(json!({"type":"string","pattern":"^\\d+$"}));
        assert!(validate(&digits, &json!("123")));
        assert!(!validate(&digits, &json!("١٢٣")));
    }

    #[test]
    fn objects_recurse_and_reject_unknown_nested_properties() {
        let schema = object_schema(json!({
            "type":"object",
            "properties":{
                "profile":{
                    "type":"object",
                    "properties":{"name":{"type":"string"}},
                    "required":["name"],
                    "additionalProperties":false
                }
            },
            "required":["profile"],
            "additionalProperties":false
        }));
        assert!(validate(&schema, &json!({"profile":{"name":"Acme"}})));
        assert!(!validate(
            &schema,
            &json!({"profile":{"name":"Acme","isAdmin":true}})
        ));
        assert!(!validate(
            &schema,
            &json!({"profile":{"name":"Acme"},"unexpected":true})
        ));
        assert!(!validate(&schema, &json!({"profile":{}})));
    }

    #[test]
    fn uuid_format_uses_the_uuid_v4_shape() {
        let schema = object_schema(json!({"type":"string","format":"uuid"}));
        assert!(validate(
            &schema,
            &json!("123e4567-e89b-42d3-8456-426614174000")
        ));
        assert!(validate(
            &schema,
            &json!("123E4567-E89B-42D3-8456-426614174000")
        ));
        for invalid in [
            "00000000-0000-0000-0000-000000000000",
            "123e4567-e89b-12d3-8456-426614174000",
            "123e4567-e89b-42d3-c456-426614174000",
            "123e4567e89b42d38456426614174000",
            "not-a-uuid",
        ] {
            assert!(!validate(&schema, &json!(invalid)), "{invalid}");
        }
    }

    #[test]
    fn every_pattern_in_the_generated_tool_specs_compiles() {
        let specs: Value = serde_json::from_str(include_str!("../assets/tool-specs.json")).unwrap();
        let mut patterns = 0;
        fn walk(value: &Value, patterns: &mut usize) {
            match value {
                Value::Object(object) => {
                    if let Some(pattern) = object.get("pattern").and_then(Value::as_str) {
                        *patterns += 1;
                        assert!(schema_pattern(pattern).is_some(), "bad pattern {pattern}");
                    }
                    for child in object.values() {
                        walk(child, patterns);
                    }
                }
                Value::Array(items) => {
                    for child in items {
                        walk(child, patterns);
                    }
                }
                _ => {}
            }
        }
        walk(&specs, &mut patterns);
        assert!(patterns > 0);
    }
}
