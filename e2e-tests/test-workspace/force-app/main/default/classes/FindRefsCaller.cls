/*
 * Caller class for find-references e2e testing.
 * Calls FindRefsTarget.findRefsCompute from a public method and a private helper,
 * and mentions the name in a comment and a string literal, which are not references.
 */
public class FindRefsCaller {
    public Integer publicCall() {
        return FindRefsTarget.findRefsCompute();
    }

    private Integer privateHelper() {
        // findRefsCompute is only mentioned in this comment
        String note = 'findRefsCompute';
        return FindRefsTarget.findRefsCompute() + note.length();
    }
}
