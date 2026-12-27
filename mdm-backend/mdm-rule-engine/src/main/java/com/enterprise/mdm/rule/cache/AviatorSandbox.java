package com.enterprise.mdm.rule.cache;

import com.enterprise.mdm.common.util.MaskingUtil;
import com.googlecode.aviator.AviatorEvaluator;
import com.googlecode.aviator.AviatorEvaluatorInstance;
import com.googlecode.aviator.Feature;
import com.googlecode.aviator.Options;
import com.googlecode.aviator.runtime.function.AbstractFunction;
import com.googlecode.aviator.runtime.function.FunctionUtils;
import com.googlecode.aviator.runtime.type.AviatorBoolean;
import com.googlecode.aviator.runtime.type.AviatorObject;
import com.googlecode.aviator.runtime.type.AviatorString;
import org.springframework.stereotype.Component;

import java.math.MathContext;
import java.util.Map;
import java.util.regex.Pattern;

@Component
public class AviatorSandbox {

    private final AviatorEvaluatorInstance evaluator;

    public AviatorSandbox() {
        this.evaluator = AviatorEvaluator.newInstance();
        // 开启白名单沙箱特性，禁用反射、new 实例和外部类调用
        this.evaluator.setOption(Options.FEATURE_SET, Feature.asSet(
                Feature.Assignment,
                Feature.Return,
                Feature.If,
                Feature.Let,
                Feature.StringInterpolation
        ));
        this.evaluator.setOption(Options.MAX_LOOP_COUNT, 1000);
        this.evaluator.setOption(Options.MATH_CONTEXT, MathContext.DECIMAL64);

        registerMdmFunctions();
    }

    private void registerMdmFunctions() {
        evaluator.addFunction(new AbstractFunction() {
            @Override public String getName() { return "cleanVal"; }
            @Override public AviatorObject call(Map<String, Object> env, AviatorObject arg1) {
                Object val = arg1.getValue(env);
                return new AviatorString(MaskingUtil.extractCleanValue(val));
            }
        });

        evaluator.addFunction(new AbstractFunction() {
            @Override public String getName() { return "isEmpty"; }
            @Override public AviatorObject call(Map<String, Object> env, AviatorObject arg1) {
                Object val = arg1.getValue(env);
                boolean empty = val == null || String.valueOf(val).trim().isEmpty();
                return AviatorBoolean.valueOf(empty);
            }
        });

        evaluator.addFunction(new AbstractFunction() {
            @Override public String getName() { return "notEmpty"; }
            @Override public AviatorObject call(Map<String, Object> env, AviatorObject arg1) {
                Object val = arg1.getValue(env);
                boolean ok = val != null && !String.valueOf(val).trim().isEmpty();
                return AviatorBoolean.valueOf(ok);
            }
        });

        evaluator.addFunction(new AbstractFunction() {
            @Override public String getName() { return "regexMatch"; }
            @Override public AviatorObject call(Map<String, Object> env, AviatorObject arg1, AviatorObject arg2) {
                Object val = arg1.getValue(env);
                String regex = FunctionUtils.getStringValue(arg2, env);
                if (val == null || regex == null) return AviatorBoolean.FALSE;
                return AviatorBoolean.valueOf(Pattern.matches(regex, MaskingUtil.extractCleanValue(val)));
            }
        });

        evaluator.addFunction(new AbstractFunction() {
            @Override public String getName() { return "valueEq"; }
            @Override public AviatorObject call(Map<String, Object> env, AviatorObject arg1, AviatorObject arg2) {
                Object a = arg1.getValue(env);
                Object b = arg2.getValue(env);
                return AviatorBoolean.valueOf(isSemanticEqual(a, b));
            }
        });
    }

    public static boolean isSemanticEqual(Object a, Object b) {
        String sa = a == null ? "" : String.valueOf(a).trim();
        String sb = b == null ? "" : String.valueOf(b).trim();
        if (sa.equalsIgnoreCase(sb)) return true;
        String ca = MaskingUtil.extractCleanValue(sa);
        String cb = MaskingUtil.extractCleanValue(sb);
        if (ca.equalsIgnoreCase(cb)) return true;
        boolean hasBraceA = sa.contains(" {") && sa.endsWith("}");
        boolean hasBraceB = sb.contains(" {") && sb.endsWith("}");
        if (hasBraceA && !hasBraceB) {
            String nameA = sa.substring(sa.indexOf(" {") + 2, sa.length() - 1).trim();
            if (!nameA.isEmpty() && nameA.equalsIgnoreCase(cb)) return true;
        }
        if (hasBraceB && !hasBraceA) {
            String nameB = sb.substring(sb.indexOf(" {") + 2, sb.length() - 1).trim();
            if (!nameB.isEmpty() && nameB.equalsIgnoreCase(ca)) return true;
        }
        return false;
    }

    public com.googlecode.aviator.Expression compile(String expr) {
        return evaluator.compile(expr, true);
    }

    public boolean evalBoolean(String expr, Map<String, Object> env) {
        Object res = compile(expr).execute(env);
        return Boolean.TRUE.equals(res);
    }

    public void validateSyntax(String expr) {
        if (expr != null && !expr.isBlank()) {
            evaluator.validate(expr);
        }
    }
}
